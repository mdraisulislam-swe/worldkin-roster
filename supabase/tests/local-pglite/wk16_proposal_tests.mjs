// Local-only checks for supabase/proposals/wk16_apply_capacity.sql (NOT applied to any live database).
// Usage: node wk16_proposal_tests.mjs <repo>/supabase
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { freshDb } from './apply.mjs';

const root = process.argv[2];
const { db, failed, error } = await freshDb(join(root, 'migrations'));
if (failed) { console.log('MIGRATION FAILED', failed, error); process.exit(1); }
const results = [], uid = {};
async function run(role, sub, sql, params = []) {
  await db.exec('begin');
  try {
    if (role) {
      await db.exec(`set local role ${role}`);
      await db.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify(sub ? { sub, role } : { role })]);
    }
    const r = await db.query(sql, params); await db.exec('commit'); return { ok: true, rows: r.rows };
  } catch (e) { await db.exec('rollback'); return { ok: false, msg: e.message }; }
}
const as = (n, s, p) => run('authenticated', uid[n], s, p);
const op = (s, p) => run(null, null, s, p);
const check = (id, desc, cond, detail) => results.push({ id, pass: !!cond, desc, detail: cond ? '' : JSON.stringify(detail ?? null).slice(0, 240) });
const val = (r) => (r.ok && r.rows[0] ? Object.values(r.rows[0])[0] : undefined);
const apply = (n, opp) => as(n, `select public.apply_to_opportunity($1, 'Keen to help')`, [opp]);
const isFull = (r) => !r.ok && r.msg.includes('WK_OPPORTUNITY_FULL');

// ---- setup (operator): verified org, application-mode published opportunity, one future shift (cap 2, waitlist 1)
for (const n of ['owner', 'a', 'b', 'c', 'd', 'e', 'f', 'g']) {
  uid[n] = val(await op(`insert into auth.users (email, raw_user_meta_data, email_confirmed_at) values ($1,$2,now()) returning id`, [`${n}@wk.test`, { full_name: n.toUpperCase() }]));
}
const org = val(await as('owner', `select public.create_organization('Relief One','relief-one','humanitarian','BD','desc',null)`));
await op(`update public.organizations set status='verified' where id=$1`, [org]);
const mkOpp = async (title, extra = '') => val(await op(
  `insert into public.opportunities (country_code, city, org_id, title, description, cause, status, selection_mode, created_by${extra ? ', ' + extra.split('=')[0] : ''})
   values ('BD', 'Dhaka', $1, $2, 'A description long enough for the check.', 'humanitarian', 'published', 'application', $3${extra ? ', ' + extra.split('=')[1] : ''}) returning id`, [org, title, uid.owner]));
const opp = await mkOpp('Packing team');
const mkShift = async (oppId, cap, wl, startsInH = 48, status = 'scheduled') => val(await op(
  `insert into public.shifts (opportunity_id, org_id, starts_at, ends_at, capacity, waitlist_limit, status, created_by)
   values ($1, $2, now() + make_interval(hours => $3), now() + make_interval(hours => $3 + 3), $4, $5, $6::public.shift_status, $7) returning id`,
  [oppId, org, startsInH, cap, wl, status, uid.owner]));
const signup = async (shift, who, status) => op(
  `insert into public.signups (shift_id, org_id, volunteer_id, status, slot, idempotency_key)
   select s.id, s.org_id, $2, $3::public.signup_status, tstzrange(s.starts_at, s.ends_at), gen_random_uuid() from public.shifts s where s.id=$1 returning id`,
  [shift, uid[who], status]);
const shiftA = await mkShift(opp, 2, 1);
check('SETUP', 'verified org, published application-mode opportunity, future shift (cap 2, waitlist 1)', org && opp && shiftA, { org, opp, shiftA });

// ---- baseline: WITHOUT wk16 the gap exists
await signup(shiftA, 'b', 'confirmed'); await signup(shiftA, 'c', 'confirmed'); await signup(shiftA, 'd', 'waitlisted');
const gap = await apply('e', opp);
check('G1', 'baseline (wk06): a fully booked opportunity still accepts an application — the gap', gap.ok, gap);
await op(`delete from public.applications where volunteer_id=$1`, [uid.e]);
await op(`delete from public.signups where shift_id=$1`, [shiftA]);

// ---- apply wk16
await db.exec('begin;\n' + readFileSync(join(root, 'proposals', 'wk16_apply_capacity.sql'), 'utf8') + '\ncommit;');
check('P0', 'grant preserved: authenticated can still execute apply_to_opportunity',
  val(await op(`select has_function_privilege('authenticated', 'public.apply_to_opportunity(uuid,text)', 'execute')`)) === true);

check('C1', 'free seats → application accepted', (await apply('a', opp)).ok);
await signup(shiftA, 'b', 'confirmed'); await signup(shiftA, 'c', 'confirmed');
check('C2', 'seats full but waitlist room → still accepted (waitlist behaviour preserved)', (await apply('e', opp)).ok);
const sd = await signup(shiftA, 'd', 'waitlisted');
check('C2b', 'waitlist now full too', sd.ok, sd);
const full = await apply('f', opp);
check('C3', 'seats AND waitlist full → new application refused with WK_OPPORTUNITY_FULL', isFull(full), full);
check('C3b', 'no application row was created for the refused volunteer', val(await op(`select count(*)::int from public.applications where volunteer_id=$1`, [uid.f])) === 0);
const replay = await apply('a', opp);
check('C4', 'retry of an existing application is still returned (idempotent replay), even when full', replay.ok && replay.rows[0].apply_to_opportunity.replayed === true, replay);
await op(`update public.signups set status='cancelled', cancelled_at=now() where shift_id=$1 and volunteer_id=$2`, [shiftA, uid.b]);
check('C5', 'a cancelled confirmation releases capacity → applications accepted again', (await apply('f', opp)).ok);
await op(`update public.signups set status='confirmed', cancelled_at=null where shift_id=$1 and volunteer_id=$2`, [shiftA, uid.b]);
await op(`update public.signups set status='cancelled', cancelled_at=now() where shift_id=$1 and volunteer_id=$2`, [shiftA, uid.d]);
check('C6', 'a freed waitlist place also reopens applications', (await apply('g', opp)).ok);
await op(`update public.signups set status='waitlisted', cancelled_at=null where shift_id=$1 and volunteer_id=$2`, [shiftA, uid.d]);

// other shifts and listings
await op(`delete from public.applications where opportunity_id=$1 and volunteer_id in ($2,$3)`, [opp, uid.f, uid.g]);
await mkShift(opp, 5, 0, 72, 'cancelled');
check('C7', 'a cancelled shift with free seats does not count → still refused', isFull(await apply('f', opp)));
await mkShift(opp, 3, 0, -1); // already started (starts 1 h ago)
check('C8', 'a shift that already started does not count → still refused', isFull(await apply('f', opp)));
await mkShift(opp, 3, 0, 96);
check('C9', 'another upcoming shift with free seats → accepted', (await apply('f', opp)).ok);
const noShifts = await mkOpp('Not yet scheduled');
check('C10', 'listing with no shifts yet → accepted (unchanged behaviour)', (await apply('g', noShifts)).ok);

// existing checks unchanged
const openMode = val(await op(`insert into public.opportunities (country_code, city, org_id, title, description, cause, status, selection_mode, created_by)
  values ('BD','Dhaka',$1,'Open shift','A description long enough for the check.','humanitarian','published','open',$2) returning id`, [org, uid.owner]));
const om = await apply('g', openMode);
check('E1', 'open sign-up listing still → WK_APPLICATION_NOT_REQUIRED', !om.ok && om.msg.includes('WK_APPLICATION_NOT_REQUIRED'), om);
const late = val(await op(`insert into public.opportunities (country_code, city, org_id, title, description, cause, status, selection_mode, application_deadline, created_by)
  values ('BD','Dhaka',$1,'Closed deadline','A description long enough for the check.','humanitarian','published','application', now() - interval '1 day', $2) returning id`, [org, uid.owner]));
const dl = await apply('g', late);
check('E2', 'deadline passed still → WK_APPLICATION_DEADLINE_PASSED', !dl.ok && dl.msg.includes('WK_APPLICATION_DEADLINE_PASSED'), dl);
const self = await apply('owner', opp);
check('E3', 'organization member still → WK_CONFLICT_OF_INTEREST', !self.ok && self.msg.includes('WK_CONFLICT_OF_INTEREST'), self);
const anon = await run('anon', null, `select public.apply_to_opportunity($1, null)`, [opp]);
check('E4', 'anonymous still cannot call it', !anon.ok, anon);

// ---- rollback restores the original function
const wk06 = readFileSync(join(root, 'migrations', '20261125191231_wk06_applications_platform.sql'), 'utf8').split(/\r?\n/).slice(574, 642).join('\n');
const defBefore = val(await op(`select md5(pg_get_functiondef('public.apply_to_opportunity(uuid,text)'::regprocedure))`));
await db.exec('begin;\n' + readFileSync(join(root, 'proposals', 'wk16_apply_capacity_rollback.sql'), 'utf8') + '\ncommit;');
const defAfter = val(await op(`select md5(pg_get_functiondef('public.apply_to_opportunity(uuid,text)'::regprocedure))`));
await db.exec('begin;\n' + wk06 + '\ncommit;');
const defWk06 = val(await op(`select md5(pg_get_functiondef('public.apply_to_opportunity(uuid,text)'::regprocedure))`));
check('R1', 'rollback restores the exact wk06 function', defAfter === defWk06 && defAfter !== defBefore, { defBefore, defAfter, defWk06 });
await op(`delete from public.applications where volunteer_id=$1`, [uid.f]);
await op(`update public.shifts set status='cancelled' where opportunity_id=$1 and capacity in (3)`, [opp]);
check('R2', 'after rollback a full listing accepts applications again (original behaviour)', (await apply('f', opp)).ok);

const pass = results.filter((r) => r.pass).length;
for (const r of results) console.log(`${r.pass ? 'PASS' : 'FAIL'} ${r.id} ${r.desc}${r.detail ? ' :: ' + r.detail : ''}`);
console.log(`\n${pass}/${results.length} passed`);
process.exit(pass === results.length ? 0 : 1);
