// Local-only checks for supabase/proposals/wk27_comms.sql (NOT applied to any live database).
// Usage: node wk27_proposal_tests.mjs <repo>/supabase
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { freshDb } from './apply.mjs';

const root = process.argv[2], prop = (f) => readFileSync(join(root, 'proposals', f), 'utf8');
const { db, failed, error } = await freshDb(join(root, 'migrations'));
if (failed) { console.log('MIGRATION FAILED', failed, error); process.exit(1); }
const results = [], uid = {};
async function run(role, sub, sql, p = []) {
  await db.exec('begin');
  try {
    if (role) { await db.exec(`set local role ${role}`); await db.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify(sub ? { sub, role } : { role })]); }
    const r = await db.query(sql, p); await db.exec('commit'); return { ok: true, rows: r.rows, affected: r.affectedRows };
  } catch (e) { await db.exec('rollback'); return { ok: false, msg: e.message }; }
}
const as = (n, s, p) => run('authenticated', uid[n], s, p), anon = (s, p) => run('anon', null, s, p), op = (s, p) => run(null, null, s, p);
const val = (r) => (r.ok && r.rows[0] ? Object.values(r.rows[0])[0] : undefined);
const check = (id, desc, cond, d) => results.push({ id, pass: !!cond, desc, detail: cond ? '' : JSON.stringify(d ?? null).slice(0, 220) });
const refused = (id, d, r, c) => check(id, d, !r.ok && r.msg.includes(c), r);
const must = async (r, w) => { const x = await r; if (!x.ok) { console.log('SETUP FAILED', w, x.msg); process.exit(1); } return x; };
const tx = async (s) => { try { await db.exec('begin;\n' + s + '\ncommit;'); return ''; } catch (e) { await db.exec('rollback'); return e.message; } };
const snap = async () => JSON.stringify((await db.query(`select oid::regprocedure::text x, md5(pg_get_functiondef(oid))||coalesce(proacl::text,'') y from pg_proc where pronamespace='public'::regnamespace union all select policyname, coalesce(qual,'') from pg_policies union all select relname, relkind::text||coalesce(relacl::text,'') from pg_class where relnamespace='public'::regnamespace union all select tgname::text,'' from pg_trigger where not tgisinternal order by 1,2`)).rows);

for (const u of ['admin', 'o1', 'c1', 'o2', 'v1', 'v2', 'v3', 'v4']) uid[u] = val(await must(op(`insert into auth.users (email, raw_user_meta_data, email_confirmed_at) values ($1,$2,now()) returning id`, [`${u}@wk.test`, { full_name: u }]), u));
await must(op(`update public.profiles set platform_role='platform_admin' where id=$1`, [uid.admin]), 'a');
const mkOrg = async (who, slug) => { const o = val(await must(as(who, `select public.create_organization($1,$1,'health','BD','d',null)`, [slug]), slug)); await must(as('admin', `select public.review_organization($1,'verified',null)`, [o]), 'v'); return o; };
const A = await mkOrg('o1', 'org-a'); await mkOrg('o2', 'org-b'); await must(op(`insert into public.org_members (org_id,user_id,role) values ($1,$2,'coordinator')`, [A, uid.c1]), 'c1');
const mkOpp = async (t) => val(await must(op(`insert into public.opportunities (country_code,city,org_id,title,description,cause,status,created_by) values ('BD','Dhaka',$1,$2,'A description long enough for the check.','health','published',$3) returning id`, [A, t, uid.o1]), t));
const mkShift = async (o, h, st = 'scheduled') => val(await must(op(`insert into public.shifts (opportunity_id,org_id,starts_at,ends_at,capacity,waitlist_limit,status,created_by) values ($1,$2,now()+make_interval(hours=>$3),now()+make_interval(hours=>$3+2),9,9,$4::public.shift_status,$5) returning id`, [o, A, h, st, uid.o1]), 's'));
const mkSign = async (s, w, st = 'confirmed') => val(await must(op(`insert into public.signups (shift_id,org_id,volunteer_id,status,slot,idempotency_key) select id,org_id,$2,$3::public.signup_status,tstzrange(starts_at,ends_at),gen_random_uuid() from public.shifts where id=$1 returning id`, [s, uid[w], st]), 'g'));
const o1 = await mkOpp('One'), o2 = await mkOpp('Two'), empty = await mkOpp('Empty'), s1 = await mkShift(o1, 48), s1b = await mkShift(o1, 72), past = await mkShift(o2, -30);
await mkSign(s1, 'v1'); await mkSign(s1b, 'v1'); await mkSign(s1, 'v2', 'waitlisted'); await mkSign(s1b, 'v3'); const gp = await mkSign(past, 'v4'), gn = await mkSign(past, 'v2');
const base = await snap(); check('P1', 'applies, rolls back exactly, applies again', (await tx(prop('wk27_comms.sql'))) === '' && (await tx(prop('wk27_comms_rollback.sql'))) === '' && (await snap()) === base && (await tx(prop('wk27_comms.sql'))) === '');
// ---- announcements
const say = (w, o = o1, t = 'Meeting point', b = 'We meet at the main gate at nine.') => as(w, 'select public.send_announcement($1,$2,$3)', [o, t, b]), got = async (w) => val(await op(`select count(*)::int from public.notifications where user_id=$1 and kind='org_announcement'`, [uid[w]]));
for (const w of ['o2', 'v1', 'admin']) refused(`A1-${w}`, 'only staff of that organization', await say(w), 'WK_OPPORTUNITY_NOT_FOUND'); check('A2', 'not visitors', !(await anon('select public.send_announcement($1,$2,$3)', [o1, 'Title', 'Long enough body'])).ok);
for (const [id, a] of [['A3', ['x']], ['A4', [undefined, 'short']], ['A5', ['See https://evil.example']], ['A6', [undefined, 'Please open www.evil.example now']]]) refused(id, 'invalid text or a link', await say('c1', o1, ...a), 'WK_INVALID_INPUT');
refused('A7', 'nobody to tell: no upcoming confirmed place', await say('o1', empty), 'WK_ANNOUNCEMENT_NOBODY'); refused('A8', 'past shifts do not count', await say('o1', o2), 'WK_ANNOUNCEMENT_NOBODY');
const r = await say('c1'); check('A9', 'a coordinator writes to confirmed people, once each', r.ok && val(r).recipients === 2 && (await got('v1')) === 1 && (await got('v3')) === 1 && (await got('v2')) === 0 && (await got('v4')) === 0, r);
check('A10', 'kept for staff and administrators only', (await as('o1', 'select id from public.announcements')).rows.length === 1 && (await as('admin', 'select id from public.announcements')).rows.length === 1 && (await as('o2', 'select id from public.announcements')).rows.length === 0 && (await as('v1', 'select id from public.announcements')).rows.length === 0 && !(await as('o1', 'delete from public.announcements')).ok); check('A11', 'audited', val(await op(`select count(*)::int from public.audit_logs where entity_type='announcements' and org_id=$1`, [A])) === 1);
await must(as('admin', `select public.admin_set_suspension($1,true,'x')`, [uid.v3]), 's'); check('A12', 'suspended people are not told', val(await say('o1')).recipients === 1); await must(as('admin', `select public.admin_set_suspension($1,false,'x')`, [uid.v3]), 's'); refused('A13', 'two a day for one opportunity', await say('o1'), 'WK_ANNOUNCEMENT_LIMIT');
await op(`update public.announcements set created_at=now()-interval '2 days'`); await must(as('admin', `select public.admin_set_suspension($1,true,'x')`, [uid.o1]), 's'); refused('A14', 'a suspended person cannot', await say('o1'), 'WK_ACCOUNT_SUSPENDED'); await must(as('admin', `select public.admin_set_suspension($1,false,'x')`, [uid.o1]), 's'); await must(as('admin', `select public.review_organization($1,'suspended','r')`, [A]), 's'); refused('A15', 'a suspended organization cannot', await say('o1'), 'WK_ORG_NOT_VERIFIED'); await must(as('admin', `select public.review_organization($1,'verified',null)`, [A]), 'v');
for (let i = 0; i < 5; i++) { const o = await mkOpp(`Listing ${i}`), s = await mkShift(o, 100 + i * 5); await mkSign(s, 'v4'); await must(say('o1', o), `l${i}`); } refused('A16', 'five a day for an organization', await say('o1'), 'WK_ANNOUNCEMENT_LIMIT');
// ---- preferences
const mute = (w, l) => as(w, 'insert into public.notification_preferences (user_id,muted) values (auth.uid(),$1) on conflict (user_id) do update set muted=excluded.muted', [l]);
for (const k of ['offer_new', 'signup_cancelled', 'account_status', 'complaint_update', 'org_status', 'anything']) check(`N1-${k}`, 'important kinds cannot be muted', !(await mute('v1', [k])).ok);
check('N2', 'a person mutes announcements', (await mute('v1', ['org_announcement'])).ok); await op(`update public.announcements set created_at=now()-interval '2 days'`); const before = await got('v1'); await must(say('o1'), 'm'); check('N3', 'and gets none; others do', (await got('v1')) === before && (await got('v3')) === 2);
check('N4', 'others cannot read or write it', (await as('v2', 'select * from public.notification_preferences')).rows.length === 0 && !(await as('v2', 'insert into public.notification_preferences (user_id,muted) values ($1,$2)', [uid.v3, ['org_announcement']])).ok && (await as('admin', `update public.notification_preferences set muted='{}'`)).affected === 0 && !(await anon('select 1 from public.notification_preferences')).ok);
await must(mute('v1', ['org_announcement', 'hours_verified']), 'm'); await op(`select public._notify($1,'offer_new','Offer',null,'/me')`, [uid.v1]); await op(`select public._notify($1,'hours_verified','Hours',null,'/me')`, [uid.v1]); check('N5', 'unmutable kinds always arrive', val(await op(`select string_agg(kind,',') from public.notifications where user_id=$1 and kind in ('offer_new','hours_verified')`, [uid.v1])) === 'offer_new'); check('N6', 'unmuting works', (await mute('v1', [])).ok);
// ---- report
await must(as('o1', 'select public.record_attendance($1,true,2,null)', [gp]), 'att'); await must(as('o1', 'select public.record_attendance($1,false,null,null)', [gn]), 'no');
const rep = (w, from = 60, to = 0) => as(w, `select * from public.org_report($1,current_date-$2::int,current_date-$3::int)`, [A, from, to]); let t = (await rep('c1')).rows;
check('R1', 'results of shifts that were held', t.length === 1 && t[0].title === 'Two' && Number(t[0].shifts_held) === 1 && Number(t[0].volunteers) === 1 && Number(t[0].sessions) === 1 && Number(t[0].verified_hours) === 2 && Number(t[0].no_shows) === 1, t); check('R2', 'outside the period: nothing', (await rep('c1', 60, 30)).rows.length === 0);
for (const w of ['o2', 'v4', 'admin']) refused(`R3-${w}`, 'only its staff', await rep(w), 'WK_FORBIDDEN'); for (const [a, b] of [[0, 5], [400, 0]]) refused(`R4-${a}`, 'invalid period', await rep('o1', a, b), 'WK_INVALID_INPUT'); check('R5', 'no names', Object.keys(t[0]).join() === 'opportunity_id,title,shifts_held,volunteers,sessions,verified_hours,no_shows');
let s = ''; for (const f of ['wk18_suspended_person_access', 'wk17_suspension_access', 'wk20_team_roles', 'wk21_trust', 'wk22_safety', 'wk23_private_reviews', 'wk24_records', 'wk25_profile_details', 'wk26_donor_requests']) s += await tx(prop(`${f}.sql`)); check('T1', 'the other proposals apply after it', s === '', s);
await must(as('admin', `select public.admin_correct_attendance((select id from public.participation_records where signup_id='${gp}'),2,1,'reason long enough','evidence long enough')`), 'cor'); t = (await rep('o1')).rows; check('T2', 'the report uses corrected hours', Number(t[0].verified_hours) === 1, t); check('T3', 'and it rolls back and applies again', (await tx(prop('wk27_comms_rollback.sql'))) === '' && (await tx(prop('wk27_comms.sql'))) === '');

const pass = results.filter((r0) => r0.pass).length;
for (const r0 of results) if (!r0.pass) console.log(`FAIL ${r0.id} ${r0.desc}${r0.detail ? ' :: ' + r0.detail : ''}`);
console.log(`\n${pass}/${results.length} passed`);
process.exit(pass === results.length ? 0 : 1);
