// Local-only checks for supabase/proposals/wk28_staff_hours.sql (NOT applied to any live database).
// Usage: node wk28_proposal_tests.mjs <repo>/supabase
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
    if (role) { await db.exec(`set local role ${role}`); await db.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub, role })]); }
    const r = await db.query(sql, p); await db.exec('commit'); return { ok: true, rows: r.rows };
  } catch (e) { await db.exec('rollback'); return { ok: false, msg: e.message }; }
}
const as = (n, s, p) => run('authenticated', uid[n], s, p), op = (s, p) => run(null, null, s, p);
const val = (r) => (r.ok && r.rows[0] ? Object.values(r.rows[0])[0] : undefined);
const check = (id, desc, cond, d) => results.push({ id, pass: !!cond, desc, detail: cond ? '' : JSON.stringify(d ?? null).slice(0, 220) });
const refused = (id, d, r, c) => check(id, d, !r.ok && r.msg.includes(c), r), allowed = (id, d, r) => check(id, d, r.ok, r);
const must = async (r, w) => { const x = await r; if (!x.ok) { console.log('SETUP FAILED', w, x.msg); process.exit(1); } return x; };
const tx = async (s) => { try { await db.exec('begin;\n' + s + '\ncommit;'); return ''; } catch (e) { await db.exec('rollback'); return e.message; } };
const snap = async () => JSON.stringify((await db.query(`select oid::regprocedure::text x, md5(pg_get_functiondef(oid))||coalesce(proacl::text,'') y from pg_proc where pronamespace='public'::regnamespace and prokind='f' union all select tgrelid::regclass::text||tgname, pg_get_triggerdef(oid) from pg_trigger where not tgisinternal order by 1,2`)).rows);

for (const u of ['admin', 'a1', 'a2', 'b1', 'b2', 'v1', 'v2', 'v3', 'v4']) uid[u] = val(await must(op(`insert into auth.users (email, raw_user_meta_data, email_confirmed_at) values ($1,$2,now()) returning id`, [`${u}@wk.test`, { full_name: u }]), u));
await must(op(`update public.profiles set platform_role='platform_admin' where id=$1`, [uid.admin]), 'admin');
const mkOrg = async (who, slug) => { const o = val(await must(as(who, `select public.create_organization($1,$1,'health','BD','d',null)`, [slug]), slug)); await must(as('admin', `select public.review_organization($1,'verified',null)`, [o]), 'verify'); return o; };
const A = await mkOrg('a1', 'org-a'), B = await mkOrg('b1', 'org-b');
const member = (o, u, at = "now()-interval '30 days'") => must(op(`insert into public.org_members (org_id,user_id,role,created_at) values ($1,$2,'coordinator',${at})`, [o, uid[u]]), 'member');
await member(A, 'a2'); await member(B, 'b2');
const own = { [A]: 'a1', [B]: 'b1' }; let n = 0;
/** Each shift has its own hour, so that time conflicts never hide the rule under test. */
const shift = async (o, mode = 'open') => {
  const k = ++n, opp = val(await must(op(`insert into public.opportunities (country_code,city,org_id,title,description,cause,status,created_by,selection_mode) values ('BD','Dhaka',$1,$2,'A description long enough for the check.','health','published',$3,$4::public.selection_mode) returning id`, [o, `Listing ${k}`, uid[own[o]], mode]), 'opp'));
  return { opp, id: val(await must(op(`insert into public.shifts (opportunity_id,org_id,starts_at,ends_at,capacity,waitlist_limit,created_by) values ($1,$2,now()+make_interval(hours=>$3),now()+make_interval(hours=>$3+2),5,5,$4) returning id`, [opp, o, 24 + k * 4, uid[own[o]]]), 'shift')) };
};
const join1 = (u, s) => as(u, 'select public.join_shift($1,gen_random_uuid())', [s.id]);
const signup = async (u, s) => (await must(join1(u, s), 'join')) && val(await op('select id from public.signups where shift_id=$1 and volunteer_id=$2', [s.id, uid[u]]));
/** Put the shift in the past (it ended 1 to 2 hours ago) and the sign-up a day before it, with triggers off. */
/** With work marks by the organization's owner: started 180, completed 60 minutes ago (unless told not to). */
const held = async (s, marks = [180, 60]) => {
  await db.exec(`set session_replication_role = replica; update public.shifts set starts_at=now()-interval '3 hours', ends_at=now()-interval '1 hour' where id='${s.id}'; update public.signups set created_at=now()-interval '1 day' where shift_id='${s.id}'; set session_replication_role = default;`);
  if (marks) for (const [k, m] of [['started', marks[0]], ['completed', marks[1]]]) if (m !== null) await db.exec(`set session_replication_role = replica; insert into public.work_marks (signup_id,org_id,volunteer_id,kind,marked_at,marked_by) select g.id,g.org_id,g.volunteer_id,'${k}',now()-interval '${m} minutes',o.created_by from public.signups g join public.organizations o on o.id=g.org_id where g.shift_id='${s.id}' and g.status='confirmed'; set session_replication_role = default;`);
};
const leave = (u) => must(as('a1', 'select public.remove_org_member($1,$2)', [A, uid[u]]), 'leave');
/** Moves the last "left the organization" entry of a person back in time. */
const leftAt = (u, ago) => db.exec(`set session_replication_role = replica; update public.audit_logs set occurred_at=now()-interval '${ago}' where id=(select max(id) from public.audit_logs where entity_type='org_members' and action='delete' and entity_id='${uid[u]}'); set session_replication_role = default;`);
const BEFORE = "now()-interval '6 hours'", DURING = "now()-interval '2 hours'", AFTER = "now()-interval '30 minutes'";
const mark = (u, g) => as(u, 'select public.mark_work_completed($1)', [g]), begin = (u, g) => as(u, 'select public.mark_work_started($1)', [g]);
/** Moves the completion to a test time with triggers off (the app has no way to do this). */
const done = (g, at) => db.exec(`set session_replication_role = replica; update public.work_marks set marked_at=${at} where signup_id='${g}' and kind='completed'; set session_replication_role = default;`);
const mins = (m) => `now()-interval '${m} minutes'`;
const confirm = (u, g) => as(u, 'select public.record_attendance($1,true,1,null)', [g]);
const apply = async (u, s) => { const r = await must(as(u, 'select public.apply_to_opportunity($1,$2)', [s.opp, 'I would like to help.']), 'apply'); return val(r).application_id; };

// A sign-up and a record made before the rules: they must survive unchanged.
const oldS = await shift(A), oldG = await signup('a2', oldS), doneS = await shift(A), doneG = await signup('v4', doneS); await held(doneS, null); await must(confirm('a1', doneG), 'old record');
const rows = async () => JSON.stringify((await db.query('select * from public.signups order by id')).rows) + JSON.stringify((await db.query('select * from public.participation_records order by id')).rows), keep = await rows();
const base = await snap();
check('P1', 'applies, rolls back exactly, applies again', (await tx(prop('wk28_staff_hours.sql'))) === '' && (await tx(prop('wk28_staff_hours_rollback.sql'))) === '' && (await snap()) === base && (await tx(prop('wk28_staff_hours.sql'))) === '');
check('P2', 'existing sign-ups and records are unchanged', (await rows()) === keep);
check('P4', 'only signed-in people can call the mark; it takes no time from the client; the table is read-only for them', val(await op(`select has_function_privilege('authenticated','public.mark_work_completed(uuid)','execute') and not has_function_privilege('anon','public.mark_work_completed(uuid)','execute') and not has_table_privilege('authenticated','public.work_marks','insert,update,delete,truncate') and not has_table_privilege('anon','public.work_marks','select') and not has_function_privilege('authenticated','public._mark_work(uuid,text)','execute') and not has_function_privilege('anon','public.mark_work_started(uuid)','execute') and (select count(*)=2 and bool_and(pronargs=1) from pg_proc where proname like 'mark\_work\_%')`)) === true);
for (const f of ['tg_no_staff_signup', 'tg_independent_hours']) check(`P3-${f}`, 'app roles cannot call it; search_path is fixed', val(await op(`select not has_function_privilege('authenticated',oid,'execute') and not has_function_privilege('anon',oid,'execute') and proconfig::text like '%search_path=%' from pg_proc where proname=$1`, [f])) === true);

// ---- 1. sign-up
const s1 = await shift(A); for (const u of ['a1', 'a2']) refused(`S1-${u}`, 'administrator and coordinator cannot join their own organization', await join1(u, s1), 'WK_CONFLICT_OF_INTEREST');
check('S2', 'a refused join leaves nothing behind', val(await op('select count(*)::int from public.signups where shift_id=$1', [s1.id])) === 0);
allowed('S3', 'a normal volunteer can join', await join1('v1', s1)); allowed('S4', 'staff of another organization can join', await join1('b1', s1)); allowed('S5', 'and the other way round', await join1('a2', await shift(B)));
await must(op(`update public.profiles set suspended_at=null where id=$1`, [uid.a2]), 'x'); allowed('S6', 'an earlier staff sign-up can be cancelled', await as('a2', 'select public.cancel_signup($1,null)', [oldG]));
const key = 'b7c1d7c0-0000-4000-8000-000000000001', s7 = await shift(A); await must(as('v2', 'select public.join_shift($1,$2)', [s7.id, key]), 'k'); check('S7', 'a repeated request still returns the first answer', val(await as('v2', 'select public.join_shift($1,$2)', [s7.id, key]))?.replayed === true);
// ---- applications keep working
const ap = await shift(A, 'application'); refused('A1', 'staff still cannot apply', await as('a2', 'select public.apply_to_opportunity($1,$2)', [ap.opp, 'x']), 'WK_CONFLICT_OF_INTEREST');
const app = await apply('v3', ap), offer = val(await must(as('a1', 'select public.send_offer($1,$2,null)', [app, ap.id]), 'offer')).offer_id; allowed('A2', 'a volunteer can accept an offer', await as('v3', 'select public.accept_offer($1,gen_random_uuid())', [offer]));
const ap2 = await shift(A, 'application'), app2 = await apply('v3', ap2), offer2 = val(await must(as('a1', 'select public.send_offer($1,$2,null)', [app2, ap2.id]), 'offer')).offer_id; await member(A, 'v3'); refused('A3', 'not after becoming staff', await as('v3', 'select public.accept_offer($1,gen_random_uuid())', [offer2]), 'WK_CONFLICT_OF_INTEREST');
check('A4', 'and the offer is still pending', val(await op('select status::text from public.offers where id=$1', [offer2])) === 'pending'); await must(as('a1', 'select public.remove_org_member($1,$2)', [A, uid.v3]), 'rm');
// ---- 2. hours
const h1 = await shift(A), g1 = await signup('v1', h1); await held(h1); allowed('H1', 'a normal volunteer gets hours', await confirm('a1', g1));
for (const [id, at, what] of [['H2a', BEFORE, 'before the shift'], ['H2b', DURING, 'during the shift']]) {
  const h = await shift(A), g = await signup('v2', h); await held(h); await done(g, mins(60)); await member(A, 'v2', at); refused(id, `became staff ${what}: no hours`, await confirm('a1', g), 'WK_CONFLICT_OF_INTEREST');
  check(`${id}-state`, 'the sign-up is not half changed', val(await op('select status::text from public.signups where id=$1', [g])) === 'confirmed');
  await leave('v2'); refused(`${id}-left`, 'leaving just before confirmation does not help', await confirm('a1', g), 'WK_CONFLICT_OF_INTEREST'); allowed(`${id}-absent`, 'absence can still be recorded', await as('a1', 'select public.record_attendance($1,false,null,null)', [g])); await leftAt('v2', '9 days');
}
const h3 = await shift(A), g3 = await signup('v2', h3); await held(h3); await done(g3, mins(60)); await member(A, 'v2', BEFORE); await leave('v2'); await leftAt('v2', '5 hours'); refused('H3', 'staff only between signing up and the shift: no hours', await confirm('a1', g3), 'WK_CONFLICT_OF_INTEREST'); await leftAt('v2', '9 days');
const m14 = await shift(A), g14 = await signup('v3', m14), h4 = await shift(A), g4 = await signup('v3', h4); await held(h4); await done(g4, mins(60)); await leftAt('v3', '9 days'); await member(A, 'v3', AFTER); allowed('H4', 'finished the work, then became staff: hours are kept', await confirm('a1', g4));
const h5 = await shift(A), g5 = await signup('v4', h5); await held(h5); await done(g5, mins(60)); await member(A, 'v4', AFTER); await leave('v4'); allowed('H5', 'finished the work, became staff, left again: hours are kept', await confirm('a1', g5)); await leftAt('v4', '9 days');
const total = val(await op('select count(*)::int from public.participation_records where volunteer_id=$1', [uid.v1])); await member(A, 'v1', AFTER); check('H8', 'records made before becoming staff stay', total === 1 && val(await op('select count(*)::int from public.participation_records where volunteer_id=$1', [uid.v1])) === 1); await leave('v1'); await leftAt('v1', '9 days');
const h6 = await shift(A), g6 = await signup('v2', h6); await held(h6); allowed('H6', 'a former member who signs up afterwards is a normal volunteer', await confirm('a1', g6));
const h7 = await shift(B), g7 = await signup('a1', h7); await held(h7); allowed('H7', 'staff earn hours at another organization', await confirm('b1', g7));
// ---- 2b. the actual completion is the boundary (planned: started 180, ends 60 minutes ago)
for (const [id, what, d, m, ok] of [
  ['C1', 'early completion, staff after it but before the planned end: kept', 120, 90, true], ['C2', 'early completion, staff before it: refused', 120, 150, false],
  ['C3', 'delayed completion, staff after the planned end but before completing: refused', 10, 30, false], ['C4', 'delayed completion, staff after it: kept', 30, 10, true], ['C5', 'the same instant: refused', 45, 45, false],
]) {
  const h = await shift(A), g = await signup('v2', h); await held(h); await done(g, mins(d)); await member(A, 'v2', mins(m));
  if (id === 'C5') await db.exec(`set session_replication_role = replica; update public.org_members set created_at=(select marked_at from public.work_marks where signup_id='${g}' and kind='completed') where user_id='${uid.v2}'; set session_replication_role = default;`);
  const x = await confirm('a1', g); if (ok) allowed(id, what, x); else refused(id, what, x, 'WK_CONFLICT_OF_INTEREST');
  await leave('v2'); if (!ok) refused(`${id}-left`, 'also after leaving', await confirm('a1', g), 'WK_CONFLICT_OF_INTEREST'); await leftAt('v2', '9 days');
}
const c6 = await shift(A), gc6 = await signup('v2', c6); await held(c6, null); await member(A, 'v2', AFTER); refused('C6', 'no mark: staff after the planned end is refused, nothing is guessed', await confirm('a1', gc6), 'WK_CONFLICT_OF_INTEREST');
await must(begin('a1', gc6), 'late'); await must(mark('a1', gc6), 'late'); refused('C7', 'a late mark does not go back in time', await confirm('a1', gc6), 'WK_CONFLICT_OF_INTEREST'); await leave('v2'); refused('C8', 'nor with leaving', await confirm('a1', gc6), 'WK_CONFLICT_OF_INTEREST'); await leftAt('v2', '9 days');
// ---- 2c. the mark itself
const m1 = await shift(A), gm = await signup('v4', m1); refused('M1', 'not before the shift starts', await begin('a1', gm), 'WK_SHIFT_NOT_STARTED'); await held(m1, null);
refused('M1b', 'completion needs a start', await mark('a1', gm), 'WK_WORK_NOT_STARTED'); refused('M1c', 'the volunteer cannot start it', await begin('v4', gm), 'WK_SIGNUP_NOT_FOUND'); await must(begin('a1', gm), 'start');
for (const u of ['v4', 'v1', 'b1', 'admin']) refused(`M2-${u}`, 'not the volunteer, a stranger, other staff or the platform admin', await mark(u, gm), 'WK_SIGNUP_NOT_FOUND');
await must(as('admin', `select public.admin_set_suspension($1,true,'x')`, [uid.a2]), 'sus'); refused('M3', 'not suspended staff', await mark('a2', gm), 'WK_ACCOUNT_SUSPENDED'); await must(as('admin', `select public.admin_set_suspension($1,false,'x')`, [uid.a2]), 'sus');
const t0 = Date.now(), k1 = val(await must(mark('a1', gm), 'm')); check('M4', 'the time is the database clock', !k1.replayed && Math.abs(new Date(k1.marked_at) - t0) < 60000, k1);
const k2 = val(await must(mark('a2', gm), 'm')); check('M5', 'a second mark keeps the first time and marker', k2.replayed === true && k2.marked_at === k1.marked_at && val(await op(`select marked_by from public.work_marks where signup_id=$1 and kind='completed'`, [gm])) === uid.a1);
for (const [id, q] of [['M6', 'update public.work_marks set marked_at=now()'], ['M7', 'delete from public.work_marks']]) { check(`${id}-app`, 'staff cannot change it', !(await as('a1', q)).ok); refused(`${id}-db`, 'not even the database owner by a plain statement', await op(q), 'WK_APPEND_ONLY'); }
check('M8', 'staff cannot insert their own time', !(await as('a1', 'insert into public.work_marks (signup_id,org_id,volunteer_id,kind,marked_at,marked_by) values ($1,$2,$3,$5,now(),$4)', [gm, A, uid.v4, uid.a1, 'started'])).ok);
check('M9', 'it is in the audit log with the marker', val(await op(`select count(*)::int from public.audit_logs where entity_type='work_marks' and action='insert' and org_id=$1 and actor_id=$2 and details->>'signup_id'=$3 and details->>'kind'='completed'`, [A, uid.a1, gm])) === 1);
const sees = async (u) => (await as(u, 'select 1 from public.work_marks where signup_id=$1', [gm])).rows.length; check('M10', 'the volunteer and the staff see it; others do not', (await sees('v4')) === 2 && (await sees('a2')) === 2 && (await sees('b1')) === 0 && (await sees('v1')) === 0);
refused('M11', 'marked as completed at once: one hour is refused', await confirm('a2', gm), 'WK_HOURS_EXCEED_RECORDED'); const m12 = await shift(A), g12 = await signup('v4', m12); await must(as('v4', 'select public.cancel_signup($1,null)', [g12]), 'c'); await held(m12, null); refused('M12', 'not a cancelled place', await mark('a1', g12), 'WK_INVALID_STATE');
const m13 = await shift(A), g13 = await signup('v4', m13); await held(m13, null); await db.exec(`set session_replication_role = replica; update public.shifts set starts_at=now()-interval '9 days', ends_at=now()-interval '8 days' where id='${m13.id}'; set session_replication_role = default;`); refused('M13', 'not after the window', await mark('a1', g13), 'WK_ATTENDANCE_WINDOW_CLOSED');
await held(m14, null); refused('M14', 'staff cannot mark their own earlier place', await begin('v3', g14), 'WK_SELF_VERIFICATION');
// ---- 2d. hours never exceed the recorded time (planned: 2 hours)
const give = (g, h, u = 'a1') => as(u, 'select public.record_attendance($1,true,$2,null)', [g, h]);
for (const [id, what, marks, no, yes] of [
  ['D1', 'early completion: 1 hour worked', [180, 120], 1.01, 1], ['D2', 'late arrival: 45 minutes worked', [105, 60], 0.76, 0.75], ['D3', 'late arrival and late completion', [90, 20], 1.17, 1.16], ['D4', 'a few seconds are rounded down', [120.4, 60], 1.01, 1],
]) { const s = await shift(A), g = await signup('v2', s); await held(s, marks); refused(id, what + ': more is refused', await give(g, no), 'WK_HOURS_EXCEED_RECORDED'); refused(`${id}-full`, 'the planned length is never given by itself', await give(g, null), 'WK_HOURS_EXCEED_RECORDED'); allowed(`${id}-ok`, what + ': the recorded time is allowed', await give(g, yes)); }
{ const s = await shift(A), g = await signup('v2', s); await held(s, [180, 5]); refused('D5', 'late completion: never more than the planned shift', await give(g, 2.5), 'WK_INVALID_HOURS'); allowed('D5-ok', 'late completion: the planned shift is allowed', await give(g, 2)); }
for (const [id, marks, what] of [['D6', null, 'no marks'], ['D7', [180, null], 'started only'], ['D11', [null, 60], 'completed only']]) { const s = await shift(A), g = await signup('v2', s); await held(s, marks); refused(id, `${what}: no hours, not even a little`, await give(g, 0.1), 'WK_WORK_TIME_MISSING'); check(`${id}-state`, 'and nothing is half saved', val(await op('select status::text from public.signups where id=$1', [g])) === 'confirmed'); allowed(`${id}-absent`, 'absence needs no mark', await as('a1', 'select public.record_attendance($1,false,null,null)', [g])); }
{ const s = await shift(A), g = await signup('v2', s); await held(s, [180, null]); await must(mark('a1', g), 'c'); refused('D8', 'the start cannot be moved after completion', { ok: false, msg: String(val(await begin('a2', g))?.replayed) }, 'true'); const a = await Promise.all([mark('a1', g), mark('a2', g)]); check('D9', 'repeated completions give one entry', a.every((x) => val(x)?.replayed) && val(await op(`select count(*)::int from public.work_marks where signup_id=$1 and kind='completed'`, [g])) === 1); }
check('D10', 'no new record is above its recorded time', val(await op(`select count(*)::int from public.participation_records r join public.work_marks a on a.signup_id=r.signup_id and a.kind='started' join public.work_marks b on b.signup_id=r.signup_id and b.kind='completed' where r.hours > extract(epoch from b.marked_at-a.marked_at)/3600`)) === 0);
check('D12', 'the database keeps one start and one completion for a place', val(await op(`select count(*)::int from pg_constraint where conrelid='public.work_marks'::regclass and contype='u' and pg_get_constraintdef(oid)='UNIQUE (signup_id, kind)'`)) === 1);
// ---- 3. each other
const h8 = await shift(A), g8 = await signup('b1', h8); await held(h8); refused('R1', 'b1 confirmed a1, so a1 cannot confirm b1', await confirm('a1', g8), 'WK_RECIPROCAL_VERIFICATION'); allowed('R2', 'a colleague of a1 can', await confirm('a2', g8));
const r3 = await shift(A), gr3 = await signup('v1', r3); await held(r3); await done(gr3, mins(60)); await member(A, 'v1', AFTER); refused('R3', 'nobody confirms themselves, also for work before becoming staff', await confirm('v1', gr3), 'WK_SELF_VERIFICATION'); allowed('R3b', 'a colleague confirms it', await confirm('a1', gr3)); refused('R3c', 'the new staff member cannot confirm that colleague back', await (async () => { const b = await shift(B), gb = await signup('a1', b); await member(B, 'v1'); await held(b); return confirm('v1', gb); })(), 'WK_RECIPROCAL_VERIFICATION');
const h9 = await shift(B), g9 = await signup('v4', h9); await held(h9); allowed('R4', 'no link between the two people: no limit', await confirm('b2', g9)); const h10 = await shift(B), g10 = await signup('v4', h10); await held(h10); allowed('R5', 'the same verifier may confirm the same volunteer again', await confirm('b2', g10));
check('R6', 'no staff record and no mutual pair exists', val(await op(`select count(*)::int from public.participation_records r where exists (select 1 from public.participation_records x where x.volunteer_id=r.verified_by and x.verified_by=r.volunteer_id)`)) === 0);
// ---- other proposals, rollback
let e = ''; for (const f of ['wk18_suspended_person_access', 'wk17_suspension_access', 'wk20_team_roles', 'wk21_trust', 'wk22_safety', 'wk23_private_reviews', 'wk24_records', 'wk25_profile_details', 'wk26_donor_requests', 'wk27_comms']) e += await tx(prop(`${f}.sql`)); check('T1', 'the other proposals apply after it', e === '', e);
refused('T2', 'the rule holds with them', await join1('a2', await shift(A)), 'WK_CONFLICT_OF_INTEREST');
refused('T3', 'rollback stops while completion times exist', { ok: false, msg: await tx(prop('wk28_staff_hours_rollback.sql')) }, 'rollback stopped');
await db.exec(`set session_replication_role = replica; delete from public.work_marks; set session_replication_role = default;`); check('T3b', 'and runs without them, with the others present', (await tx(prop('wk28_staff_hours_rollback.sql'))) === ''); allowed('T4', 'after rollback the old behaviour is back', await join1('a2', await shift(A)));

const pass = results.filter((r) => r.pass).length;
for (const r of results) if (!r.pass) console.log(`FAIL ${r.id} ${r.desc}${r.detail ? ' :: ' + r.detail : ''}`);
console.log(`\n${pass}/${results.length} passed`);
process.exit(pass === results.length ? 0 : 1);
