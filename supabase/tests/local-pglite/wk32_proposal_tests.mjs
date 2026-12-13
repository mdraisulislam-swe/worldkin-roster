// Local-only checks for supabase/proposals/wk32_location_sharing.sql (NOT applied to any live database).
// Usage: node wk32_proposal_tests.mjs <repo>/supabase
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { freshDb } from './apply.mjs';

const root = process.argv[2];
const { db, failed, error } = await freshDb(join(root, 'migrations'));
if (failed) { console.log('MIGRATION FAILED', failed, error); process.exit(1); }
let applied = { ok: true };
try { await db.exec('begin;\n' + readFileSync(join(root, 'proposals', 'wk32_location_sharing.sql'), 'utf8') + '\ncommit;'); } catch (e) { applied = { ok: false, msg: e.message }; await db.exec('rollback').catch(() => {}); }
if (!applied.ok) { console.log('PROPOSAL FAILED TO APPLY', applied.msg); process.exit(1); }

const results = [], uid = {};
async function run(role, sub, sql, params = []) {
  await db.exec('begin');
  try {
    if (role) {
      await db.exec(`set local role ${role}`);
      await db.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify(sub ? { sub, role } : { role })]);
    }
    const r = await db.query(sql, params); await db.exec('commit'); return { ok: true, rows: r.rows, affected: r.affectedRows };
  } catch (e) { await db.exec('rollback'); return { ok: false, msg: e.message, code: e.code }; }
}
const as = (n, s, p) => run('authenticated', uid[n], s, p);
const anon = (s, p) => run('anon', null, s, p);
const op = (s, p) => run(null, null, s, p);
const fixture = async (sql, p) => { await db.exec('begin'); await db.exec('set local session_replication_role = replica'); const r = await db.query(sql, p); await db.exec('commit'); return r.rows; };
const check = (id, desc, cond, detail) => results.push({ id, pass: !!cond, desc, detail: cond ? '' : JSON.stringify(detail ?? null).slice(0, 240) });
const err = (id, desc, r, needle) => check(id, desc, !r.ok && (!needle || String(r.msg).includes(needle)), r);
const val = (r) => (r.ok && r.rows[0] ? Object.values(r.rows[0])[0] : undefined);
const mine = (n) => as(n, `select status::text, audience::text, area_lat::text, area_lng::text, exact_lat, exact_lng, expires_at - started_at as dur from public.location_shares where status <> 'stopped'`);

const people = ['admin', 'o1', 'o2', 'v1', 'v2', 'v3', 'v4', 'v5', 'v6', 'x'];
for (const n of people) uid[n] = val(await op(`insert into auth.users (email, raw_user_meta_data, email_confirmed_at) values ($1,$2,now()) returning id`, [`${n}@wk.test`, { full_name: `${n.toUpperCase()} Person` }]));
await op(`update public.profiles set platform_role='platform_admin' where id=$1`, [uid.admin]);
const org1 = val(await as('o1', `select public.create_organization('Relief One','relief-one','humanitarian','BD','desc',null)`));
const org2 = val(await as('o2', `select public.create_organization('Other Two','other-two','humanitarian','BD','desc',null)`));
await as('admin', `select public.review_organization($1,'verified',null)`, [org1]);
await as('admin', `select public.review_organization($1,'verified',null)`, [org2]);
const opp = val(await as('o1', `insert into public.opportunities (org_id,title,description,cause,country_code,city,status) values ($1,'Food drive','Pack food parcels','food_security','BD','Dhaka','published') returning id`, [org1]));
// Fixtures: a shift starting in 30 minutes (inside the 1-hour pre-shift window) and one next week.
const [{ id: shiftNow }] = await fixture(`insert into public.shifts (opportunity_id,org_id,created_by,starts_at,ends_at,capacity) values ($1,$2,$3,now()+interval '30 minutes',now()+interval '3 hours',10) returning id`, [opp, org1, uid.o1]);
const [{ id: shiftLater }] = await fixture(`insert into public.shifts (opportunity_id,org_id,created_by,starts_at,ends_at,capacity) values ($1,$2,$3,now()+interval '7 days',now()+interval '7 days 2 hours',10) returning id`, [opp, org1, uid.o1]);
for (const [v, s, st] of [['v1', shiftNow, 'confirmed'], ['v2', shiftNow, 'waitlisted'], ['v3', shiftLater, 'confirmed']]) {
  await fixture(`insert into public.signups (shift_id,org_id,volunteer_id,status,slot,idempotency_key) select id, org_id, $2, $3::public.signup_status, tstzrange(starts_at, ends_at), gen_random_uuid() from public.shifts where id=$1`, [s, uid[v], st]);
}
await fixture(`insert into public.applications (opportunity_id,org_id,volunteer_id,status) values ($1,$2,$3,'submitted')`, [opp, org1, uid.v4]);
check('SETUP', 'organizations, opportunity, shifts, signups and an application created', org1 && org2 && opp && shiftNow && shiftLater);

// --- D. duration (24-hour limit)
err('D1', 'anonymous visitor cannot start a share', await anon(`select public.start_location_share('area',1,23.81,90.41)`));
err('D2', '25 hours is rejected', await as('v5', `select public.start_location_share('area',25,23.81,90.41)`), 'invalid duration');
err('D3', '3 hours (not an offered duration) is rejected', await as('v5', `select public.start_location_share('area',3,23.81,90.41)`), 'invalid duration');
const s24 = await as('v5', `select public.start_location_share('area',24,23.81,90.41)`);
const h24 = val(await as('v5', `select extract(epoch from expires_at - started_at)::int / 3600 from public.location_shares where status <> 'stopped'`));
check('D4', '24 hours is accepted and ends exactly 24 h after start', s24.ok && h24 === 24, { s24, h24 });
err('D5', 'database constraint blocks a 25-hour row even for direct operator writes',
  await op(`insert into public.location_shares (user_id,audience,expires_at) values ($1,'area',now()+interval '25 hours')`, [uid.x]), 'check');
err('D6', 'invalid coordinates are rejected', await as('x', `select public.start_location_share('area',1,123,90)`), 'invalid position');

// --- A. area rounding, no exact point outside shifts, direct access blocked
await as('v6', `select public.start_location_share('area',4,23.81234,90.41567)`);
const r6 = await mine('v6');
check('A1', 'public-area share stores only a ~5 km area (0.05°) and no exact point', r6.rows[0]?.area_lat === '23.80' && r6.rows[0]?.area_lng === '90.40' && r6.rows[0]?.exact_lat === null, r6);
check('A2', 'a volunteer sees only their own share row', val(await as('v6', `select count(*)::int from public.location_shares`)) === 1);
err('A3', 'anonymous visitor cannot read the table', await anon(`select * from public.location_shares`), 'permission denied');
err('A4', 'direct insert is denied', await as('x', `insert into public.location_shares (user_id,audience,expires_at) values (auth.uid(),'area',now()+interval '1 hour')`), 'permission denied');
err('A5', 'direct update is denied', await as('v6', `update public.location_shares set expires_at = now()+interval '30 days'`), 'permission denied');
err('A6', 'direct delete is denied', await as('v6', `delete from public.location_shares`), 'permission denied');
const again = await as('v6', `select public.start_location_share('area',1,23.81,90.41)`);
check('A7', 'starting again replaces the old share (one live share per person)', again.ok && val(await op(`select count(*)::int from public.location_shares where user_id=$1 and status<>'stopped'`, [uid.v6])) === 1, again);

// --- K. aggregation threshold (at least 5)
for (const v of ['v1', 'v2', 'v3']) await as(v, `select public.start_location_share('area',1,23.8,90.4)`);
await as('v6', `select public.set_location_share_status('paused')`);
const k4b = await anon(`select * from public.location_availability_areas()`);
check('K2', 'with 4 active volunteers in the area, nothing is public', k4b.ok && k4b.rows.length === 0, k4b);
await as('v6', `select public.set_location_share_status('active')`);
const k5 = await anon(`select * from public.location_availability_areas()`);
check('K3', 'with 5 volunteers the public sees one area count only (no ids, no points)', k5.ok && k5.rows.length === 1 && k5.rows[0].volunteers === 5 && Object.keys(k5.rows[0]).sort().join() === 'area_lat,area_lng,volunteers', { k5 });

// --- S. exact location only for an active shift, only to that organization
const shareNow = await as('v1', `select public.start_location_share('shift',4,23.81111,90.41222,15,$1)`, [shiftNow]);
check('S1', 'confirmed volunteer can share an exact position for their shift', shareNow.ok, shareNow);
err('S2', 'waitlisted volunteer cannot share for that shift', await as('v2', `select public.start_location_share('shift',4,23.8,90.4,null,$1)`, [shiftNow]), 'no confirmed upcoming signup');
err('S3', 'a volunteer with no signup cannot share for a shift', await as('x', `select public.start_location_share('shift',4,23.8,90.4,null,$1)`, [shiftNow]), 'no confirmed upcoming signup');
err('S4', 'a shift share needs a shift id', await as('v1', `select public.start_location_share('shift',4,23.8,90.4)`), 'needs a shift');
const live = await as('o1', `select * from public.shift_live_locations($1)`, [shiftNow]);
check('S5', 'organization running the shift sees the exact position', live.ok && live.rows.length === 1 && Math.abs(live.rows[0].exact_lat - 23.81111) < 1e-9, live);
check('S6', 'another organization sees nothing', (await as('o2', `select * from public.shift_live_locations($1)`, [shiftNow])).rows?.length === 0);
check('S7', 'a volunteer (non-member) sees nothing', (await as('v3', `select * from public.shift_live_locations($1)`, [shiftNow])).rows?.length === 0);
err('S8', 'anonymous visitor cannot call it', await anon(`select * from public.shift_live_locations($1)`, [shiftNow]), 'permission denied');
await as('v3', `select public.start_location_share('shift',1,23.8,90.4,null,$1)`, [shiftLater]);
check('S9', 'outside the shift window (next week) the organization sees nothing', (await as('o1', `select * from public.shift_live_locations($1)`, [shiftLater])).rows?.length === 0);
await as('v1', `select public.set_location_share_status('paused')`);
const paused = await op(`select exact_lat, exact_lng from public.location_shares where user_id=$1 and status<>'stopped'`, [uid.v1]);
check('S10', 'pausing drops the exact point and hides it from the organization', paused.rows[0]?.exact_lat === null && (await as('o1', `select * from public.shift_live_locations($1)`, [shiftNow])).rows?.length === 0, paused);

// --- O. applicant areas (organizations the volunteer applied to)
await as('v4', `select public.start_location_share('applied_orgs',8,23.81,90.41)`);
const ap = await as('o1', `select * from public.applicant_location_areas($1)`, [org1]);
check('O1', 'organization the volunteer applied to sees an approximate area only', ap.ok && ap.rows.length === 1 && ap.rows[0].volunteers === 1 && !('exact_lat' in ap.rows[0]), ap);
check('O2', 'another organization cannot read those areas', (await as('o2', `select * from public.applicant_location_areas($1)`, [org1])).rows?.length === 0);
check('O3', 'applied-org shares never appear on the public map', !(await anon(`select * from public.location_availability_areas()`)).rows.some((r) => r.volunteers > 5));

// --- X. stop and expiry clear coordinates
const stop = await as('v5', `select public.set_location_share_status('stopped')`);
const st = await op(`select status::text, area_lat, area_lng, exact_lat, exact_lng from public.location_shares where user_id=$1 order by started_at desc limit 1`, [uid.v5]);
check('X1', 'stop clears area and exact coordinates immediately', stop.ok && st.rows[0]?.status === 'stopped' && st.rows[0].area_lat === null && st.rows[0].exact_lat === null, st);
const kAfter = await anon(`select * from public.location_availability_areas()`);
check('X2', 'after one volunteer stops, the area drops below 5 and disappears', kAfter.ok && kAfter.rows.length === 0, kAfter);
await as('v5', `select public.set_location_share_status('active')`);
check('X3', 'a stopped share cannot be resumed', val(await op(`select count(*)::int from public.location_shares where user_id=$1 and status <> 'stopped'`, [uid.v5])) === 0);
await fixture(`update public.location_shares set started_at = now()-interval '3 hours', expires_at = now()-interval '1 hour' where user_id = $1 and status <> 'stopped'`, [uid.v6]);
const upd = await as('v6', `select public.update_location_share(23.9, 90.5)`);
check('X4', 'an expired share cannot be updated', upd.ok && val(await op(`select area_lat::text from public.location_shares where user_id=$1 and status<>'stopped'`, [uid.v6])) === '23.80', upd);
err('X5', 'volunteers cannot run the purge job', await as('v6', `select public.purge_expired_location_shares()`), 'permission denied');
err('X6', 'anonymous visitors cannot run the purge job', await anon(`select public.purge_expired_location_shares()`), 'permission denied');
const purged = val(await op(`select public.purge_expired_location_shares()`));
const after = await op(`select status::text, area_lat, exact_lat from public.location_shares where user_id=$1 order by started_at desc limit 1`, [uid.v6]);
check('X7', 'purge stops expired shares and clears their coordinates', purged >= 1 && after.rows[0]?.status === 'stopped' && after.rows[0].area_lat === null, { purged, after });

// --- P. function security
const defs = await op(`select p.proname, p.prosecdef, array_to_string(p.proconfig, ',') cfg from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='public' and p.proname in ('start_location_share','update_location_share','set_location_share_status','location_availability_areas','applicant_location_areas','shift_live_locations','purge_expired_location_shares')`);
check('P1', 'all 7 functions are SECURITY DEFINER with an empty search_path', defs.rows.length === 7 && defs.rows.every((r) => r.prosecdef && r.cfg === 'search_path=""'), defs.rows);
const rls = await op(`select relrowsecurity from pg_class where oid='public.location_shares'::regclass`);
check('P2', 'row level security is on', val(rls) === true);
const pol = await op(`select polname, polcmd from pg_policy where polrelid='public.location_shares'::regclass`);
check('P3', 'only an owner SELECT policy exists (no write policies)', pol.rows.length === 1 && pol.rows[0].polcmd === 'r', pol.rows);

// --- R. rollback
let rb = { ok: true };
try { await db.exec(`begin;\n${readFileSync(join(root, 'proposals', 'wk32_location_sharing_rollback.sql'), 'utf8')}\ncommit;`) } catch (e) { rb = { ok: false, msg: e.message } }
check('R1', 'rollback removes the table, types and functions', rb.ok && val(await op(`select count(*)::int from pg_proc where proname like '%location_share%' or proname in ('shift_live_locations','applicant_location_areas','location_availability_areas')`)) === 0
  && val(await op(`select count(*)::int from pg_tables where tablename='location_shares'`)) === 0, rb);

const pass = results.filter((r) => r.pass).length;
for (const r of results) console.log(`${r.pass ? 'PASS' : 'FAIL'} ${r.id} ${r.desc}${r.detail ? ' :: ' + r.detail : ''}`);
console.log(`\n${pass}/${results.length} passed`);
process.exit(pass === results.length ? 0 : 1);
