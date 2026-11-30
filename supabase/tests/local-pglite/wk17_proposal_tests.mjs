// Local-only checks for supabase/proposals/wk17_suspension_access.sql (NOT applied to any live database).
// Usage: node wk17_proposal_tests.mjs <repo>/supabase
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
    const r = await db.query(sql, params); await db.exec('commit'); return { ok: true, rows: r.rows, affected: r.affectedRows };
  } catch (e) { await db.exec('rollback'); return { ok: false, msg: e.message, code: e.code }; }
}
const as = (n, s, p) => run('authenticated', uid[n], s, p);
const op = (s, p) => run(null, null, s, p);
const check = (id, desc, cond, detail) => results.push({ id, pass: !!cond, desc, detail: cond ? '' : JSON.stringify(detail ?? null).slice(0, 260) });
const val = (r) => (r.ok && r.rows[0] ? Object.values(r.rows[0])[0] : undefined);
const must = async (r, what) => { const x = await r; if (!x.ok) { console.log('SETUP FAILED', what, x.msg); process.exit(1); } return x; };
const refused = (id, desc, r, code) => check(id, desc, !r.ok && r.msg.includes(code), r);
const ok = (id, desc, r) => check(id, desc, r.ok, r);
const n = async (who, sql, p) => val(await as(who, `select count(*)::int from ${sql}`, p));
const K = (i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`;

// ---- setup: organization A (admin o1, coordinator c1), organization B (admin o2; c1 is also its coordinator)
for (const u of ['admin', 'admin2', 'o1', 'c1', 'o2', 'v1', 'v2', 'v3', 'v4', 'v5', 'v6']) {
  uid[u] = val(await must(op(`insert into auth.users (email, raw_user_meta_data, email_confirmed_at) values ($1,$2,now()) returning id`, [`${u}@wk.test`, { full_name: u.toUpperCase() }]), u));
}
await must(op(`update public.profiles set platform_role='platform_admin' where id in ($1,$2)`, [uid.admin, uid.admin2]), 'admins');
const A = val(await must(as('o1', `select public.create_organization('Org A','org-a','health','BD','d',null)`), 'A'));
const B = val(await must(as('o2', `select public.create_organization('Org B','org-b','health','BD','d',null)`), 'B'));
for (const o of [A, B]) await must(as('admin', `select public.review_organization($1,'verified',null)`, [o]), 'verify');
await must(op(`insert into public.org_members (org_id,user_id,role) values ($1,$2,'coordinator'),($3,$2,'coordinator')`, [A, uid.c1, B]), 'c1');
await must(op(`insert into public.org_members (org_id,user_id,role) values ($1,$2,'coordinator')`, [A, uid.admin2]), 'admin2 is staff of A');
const mkOpp = async (org, mode) => val(await must(op(`insert into public.opportunities (country_code, city, org_id, title, description, cause, status, selection_mode, created_by)
  values ('BD','Dhaka',$1,'Role','A description long enough for the check.','health','published',$2::public.selection_mode,$3) returning id`, [org, mode, uid.o1]), 'opp'));
const oppA = await mkOpp(A, 'application'), openA = await mkOpp(A, 'open'), oppB = await mkOpp(B, 'application');
const mkShift = async (opp, org, startH, lenH = 3) => val(await must(op(`insert into public.shifts (opportunity_id, org_id, starts_at, ends_at, capacity, waitlist_limit, status, created_by)
  values ($1,$2, now()+make_interval(hours=>$3), now()+make_interval(hours=>$3+$4), 10, 5, 'scheduled', $5) returning id`, [opp, org, startH, lenH, uid.o1]), 'shift'));
const mkSign = async (shift, who, status = 'confirmed') => val(await must(op(`insert into public.signups (shift_id, org_id, volunteer_id, status, slot, idempotency_key)
  select s.id, s.org_id, $2, $3::public.signup_status, tstzrange(s.starts_at, s.ends_at), gen_random_uuid() from public.shifts s where s.id=$1 returning id`, [shift, uid[who], status]), 'signup'));
const future = await mkShift(oppA, A, 72), futureB = await mkShift(oppB, B, 100);
const past = await mkShift(openA, A, -10);        // ended 7 h ago (inside the 7-day window)
const old = await mkShift(openA, A, -24 * 20);    // ended ~20 days ago
const ancient = await mkShift(openA, A, -24 * 120); // ended ~120 days ago
const gone = await mkShift(openA, A, -40);
const s1 = await mkSign(past, 'v1'), s2 = await mkSign(past, 'v2'), s3 = await mkSign(past, 'v3'), s4 = await mkSign(old, 'v4'), s5 = await mkSign(ancient, 'v5');
const sGone = await mkSign(gone, 'v6'); await must(op(`update public.shifts set status='cancelled' where id=$1`, [gone]), 'cancelled shift');
const sFuture = await mkSign(future, 'v5'), sWait = await mkSign(future, 'v6', 'waitlisted');
const ownByAdmin = await mkSign(past, 'admin');
const app1 = val(await must(as('v1', `select (public.apply_to_opportunity($1,'private message') ->> 'application_id')::uuid`, [oppA]), 'app1'));
const app2 = val(await must(as('v2', `select (public.apply_to_opportunity($1,'m') ->> 'application_id')::uuid`, [oppA]), 'app2'));
const appB = val(await must(as('v1', `select (public.apply_to_opportunity($1,'m') ->> 'application_id')::uuid`, [oppB]), 'appB'));
// History recorded before any suspension: must never change.
await must(as('o1', `select public.record_attendance($1,true,2,'on time')`, [s3]), 'history');
const histSql = `select md5(string_agg(r::text, '|' order by r.id)) from public.participation_records r where r.signup_id = $1`;
const history = val(await op(histSql, [s3]));
const impact = async (who) => Number(val(await as(who, `select coalesce(sum(hours),0) from public.participation_records where volunteer_id=$1`, [uid[who]])));

const reads = async (who) => [await n(who, 'public.applications where org_id=$1', [A]), await n(who, 'public.offers where org_id=$1', [A]), await n(who, 'public.application_notes where org_id=$1', [A]),
  await n(who, 'public.signups where org_id=$1 and volunteer_id<>$2', [A, uid[who]]), await n(who, 'public.participation_records where org_id=$1', [A]),
  await n(who, `public.audit_logs where org_id=$1 and entity_type in ('applications','offers','signups','participation_records')`, [A])];
const orgApps = (who, o = A) => as(who, `select * from public.org_applications($1)`, [o]);
const roster = (who) => as(who, `select * from public.get_shift_roster($1)`, [past]);
const offer = (who, app = app2, sh = future) => as(who, `select (public.send_offer($1,$2,'hi') ->> 'offer_id')::uuid`, [app, sh]);
const attend = (who, s = s1) => as(who, `select public.record_attendance($1,true,1,null)`, [s]);
const suspendUser = (who, on) => must(as('admin', `select public.admin_set_suspension($1,$2,'test')`, [uid[who], on]), 'suspend user');
const setOrg = (st) => must(as('admin', `select public.review_organization($1,$2::public.org_status,'test reason')`, [A, st]), 'org ' + st);
const grantsSql = `select string_agg(proname||has_function_privilege('anon',oid,'execute')||has_function_privilege('authenticated',oid,'execute')||coalesce(array_to_string(proconfig,','),'')||prosecdef, ',' order by proname, oid)
  from pg_proc where pronamespace='public'::regnamespace and proname not in ('can_manage_applicants','admin_resolve_attendance','admin_correct_attendance','admin_attendance_queue','admin_attendance_records','admin_attendance_history','_admin_attendance_begin','_admin_attendance_rule','_org_suspensions','_shift_in_suspension','_attendance_reversed','_shift_hours')`;
const grantsBefore = val(await op(grantsSql));

// ---- baseline: the gap exists
await suspendUser('c1', true);
check('G1', 'baseline: a suspended coordinator still reads applicants, the roster and the audit log', (await orgApps('c1')).ok && (await roster('c1')).ok && (await reads('c1'))[0] > 0);
const g2 = await offer('c1'); check('G2', 'baseline: a suspended coordinator still sends offers', g2.ok, g2);
const g3 = await attend('c1', s2); check('G3', 'baseline: a suspended coordinator still records attendance', g3.ok, g3);
await suspendUser('c1', false);
await setOrg('suspended');
check('G4', 'baseline: staff of a suspended organization still read applicants', (await orgApps('o1')).ok);
check('G5', 'baseline: and the audit log shows an application message', (await n('o1', `public.audit_logs where org_id=$1 and details->>'message'='private message'`, [A])) > 0);
const g6 = await as('o1', `select public.review_application($1,'under_review',null,null)`, [app1]); check('G6', 'baseline: and decide applications', g6.ok, g6);
await setOrg('verified');
await must(as('o1', `select public.revoke_offer($1,'x')`, [g2.rows[0] && val(g2)]), 'revoke baseline offer');

// ---- apply wk18 (suspended person, required first), then wk17
const wk18 = 'begin;\n' + readFileSync(join(root, 'proposals', 'wk18_suspended_person_access.sql'), 'utf8') + '\ncommit;';
await db.exec(wk18);
await db.exec('begin;\n' + readFileSync(join(root, 'proposals', 'wk17_suspension_access.sql'), 'utf8') + '\ncommit;');
check('P1', 'applying changes no row: earlier attendance is identical', val(await op(histSql, [s3])) === history);
check('P2', 'grants, search_path and SECURITY DEFINER of every existing function unchanged', val(await op(grantsSql)) === grantsBefore);
check('P3', 'new functions: signed-in only, one overload each, search_path pinned',
  val(await op(`select count(*)::int from pg_proc where pronamespace='public'::regnamespace and proname in ('can_manage_applicants','admin_resolve_attendance','admin_correct_attendance','admin_attendance_queue','admin_attendance_records','admin_attendance_history')
    and not has_function_privilege('anon',oid,'execute') and has_function_privilege('authenticated',oid,'execute') and array_to_string(proconfig,',') like 'search_path=%'`)) === 6);
check('P4', 'internal helpers cannot be called by clients', val(await op(`select count(*)::int from pg_proc where pronamespace='public'::regnamespace and proname in ('_admin_attendance_begin','_admin_attendance_rule','_org_suspensions','_shift_in_suspension','_attendance_reversed','_shift_hours') and not has_function_privilege('anon',oid,'execute') and not has_function_privilege('authenticated',oid,'execute')`)) === 6);

// ---- normal work still allowed
ok('N1', 'active staff read applicants', await orgApps('c1')); ok('N2', 'active staff read the roster', await roster('c1'));
const base = await reads('o1'); check('N3', 'active admin still reads applications, offers, sign-ups, records and their audit entries', base[0] === 2 && base[1] > 0 && base[3] > 0 && base[4] > 0 && base[5] > 0, base);
const n4 = await offer('c1'); ok('N4', 'active staff send offers', n4); const liveOffer = val(n4);
refused('N5', 'staff 7-day window unchanged', await attend('o1', s4), 'WK_ATTENDANCE_WINDOW_CLOSED');
refused('N6', 'staff of another organization still refused', await attend('o2', s1), 'WK_SIGNUP_NOT_FOUND');
check('N7', 'staff of another organization see nothing', (await reads('o2')).every((x) => x === 0));

// ---- 1. suspended person
for (const who of ['c1', 'o1']) {
  await suspendUser(who, true);
  refused(`U1-${who}`, 'applicants refused', await orgApps(who), 'WK_FORBIDDEN');
  refused(`U2-${who}`, 'roster refused', await roster(who), 'WK_SHIFT_NOT_FOUND');
  const r = await reads(who); check(`U3-${who}`, 'table and audit reads return nothing', r.every((x) => x === 0), r);
  refused(`U4-${who}`, 'offer refused', await offer(who, app1), 'WK_APPLICATION_NOT_FOUND');
  refused(`U5-${who}`, 'review refused', await as(who, `select public.review_application($1,'reject','x',null)`, [app1]), 'WK_APPLICATION_NOT_FOUND');
  refused(`U6-${who}`, 'attendance refused', await attend(who), 'WK_SIGNUP_NOT_FOUND');
  refused(`U7-${who}`, 'capacity change refused', await as(who, `select public.update_shift_capacity($1,9)`, [future]), 'WK_SHIFT_NOT_FOUND');
  refused(`U8-${who}`, 'cancelling a shift refused', await as(who, `select public.cancel_shift($1,'x')`, [future]), 'WK_SHIFT_NOT_FOUND');
  refused(`U9-${who}`, 'cancelling another person’s sign-up refused', await as(who, `select public.cancel_signup($1,'x')`, [sFuture]), 'WK_SIGNUP_NOT_FOUND');
  check(`U10-${who}`, 'listing, shift, organization and private-detail edits change nothing',
    (await as(who, `update public.opportunities set title='X' where org_id=$1`, [A])).affected === 0 && (await as(who, `update public.shifts set title='X' where org_id=$1`, [A])).affected === 0
    && (await as(who, `update public.organizations set description='X' where id=$1`, [A])).affected === 0 && (await as(who, `update public.organization_private set address='X' where org_id=$1`, [A])).affected === 0);
  check(`U11-${who}`, 'private details hidden', (await n(who, 'public.organization_private where org_id=$1', [A])) === 0);
  check(`U12-${who}`, 'colleagues’ profiles hidden, own profile kept', (await n(who, 'public.profiles where id<>$1', [uid[who]])) === 0 && (await n(who, 'public.profiles where id=$1', [uid[who]])) === 1);
  if (who === 'c1') refused('U13', 'and in a second organization too', await orgApps('c1', B), 'WK_FORBIDDEN');
  ok(`U14-${who}`, 'colleague is unaffected', await orgApps(who === 'c1' ? 'o1' : 'c1'));
  await suspendUser(who, false);
  ok(`U15-${who}`, 'lifting the suspension restores access', await orgApps(who));
}
await suspendUser('v1', true);
check('U16', 'a suspended volunteer keeps own applications and sign-ups', (await n('v1', 'public.applications where volunteer_id=$1', [uid.v1])) === 2 && (await n('v1', 'public.signups where volunteer_id=$1', [uid.v1])) === 1);
ok('U17', 'and can withdraw', await as('v1', `select public.withdraw_application($1)`, [appB]));
refused('U18', 'and still cannot apply (no conflict-of-interest bypass)', await as('v1', `select public.apply_to_opportunity($1,null)`, [oppB]), 'WK_ACCOUNT_SUSPENDED');
await suspendUser('v1', false);
refused('U19', 'staff still cannot apply to their own organization', await as('c1', `select public.apply_to_opportunity($1,null)`, [oppA]), 'WK_CONFLICT_OF_INTEREST');

// ---- 2. suspended organization
await setOrg('suspended');
for (const who of ['o1', 'c1']) {
  refused(`O1-${who}`, 'applicants refused', await orgApps(who), 'WK_FORBIDDEN');
  refused(`O2-${who}`, 'roster refused', await roster(who), 'WK_SHIFT_NOT_FOUND');
  const r = await reads(who); check(`O3-${who}`, 'table and audit reads return nothing', r.every((x) => x === 0), r);
  refused(`O4-${who}`, 'offer refused', await offer(who, app1), 'WK_ORG_NOT_VERIFIED');
  refused(`O5-${who}`, 'review refused', await as(who, `select public.review_application($1,'reject','x',null)`, [app1]), 'WK_ORG_NOT_VERIFIED');
  refused(`O6-${who}`, 'attendance refused', await attend(who), 'WK_ORG_NOT_VERIFIED');
}
check('O7', 'staff keep the organization page, reason and private details', val(await as('o1', `select status_reason from public.organizations where id=$1`, [A])) === 'test reason' && (await n('o1', 'public.organization_private where org_id=$1', [A])) === 1);
check('O8', 'admins can still fix private details', (await as('o1', `update public.organization_private set address='New' where org_id=$1`, [A])).affected === 1);
check('O9', 'other audit entries (organization, team, shifts) stay readable', (await n('o1', `public.audit_logs where org_id=$1 and entity_type in ('organizations','org_members','shifts')`, [A])) > 0);
ok('O10', 'staff may revoke an offer', await as('o1', `select public.revoke_offer($1,'x')`, [liveOffer]));
ok('O11', 'a volunteer still reads and may withdraw the application', await as('v2', `select public.withdraw_application($1)`, [app2]));
check('O12', 'a volunteer still reads own record', (await impact('v3')) === 2);
ok('O13', 'staff of another organization are unaffected', await orgApps('o2', B)); ok('O14', 'a person in both keeps the active one', await orgApps('c1', B));
check('O15', 'platform admin still reads everything needed to review', (await roster('admin')).ok && (await reads('admin')).every((x) => x >= 0) && (await n('admin', 'public.applications where org_id=$1', [A])) === 2);
refused('O16', 'anonymous refused', await run('anon', null, `select * from public.org_applications($1)`, [A]), 'permission denied');
// Staff must not be able to wipe out hours that are waiting to be resolved.
refused('O17', 'staff cannot cancel a shift that already happened', await as('o1', `select public.cancel_shift($1,'x')`, [past]), 'WK_');
refused('O18', 'staff cannot cancel a sign-up on a shift that already happened', await as('o1', `select public.cancel_signup($1,'x')`, [s1]), 'WK_');
const move = await as('o1', `update public.shifts set ends_at = now() + interval '1 day' where id=$1`, [past]);
check('O19', 'staff cannot move a past shift that has sign-ups', !move.ok || move.affected === 0, move);

// ---- 3. resolution by a platform administrator while the organization is suspended
const WHY = 'Checked by the team', EV = 'Signed sheet, ref 2026-11';
const resolve = (who, s, att, h, why = WHY, ev = EV) => as(who, `select public.admin_resolve_attendance($1,$2,$3,$4,$5)`, [s, att, h, why, ev]);
const recId = async (s) => val(await op(`select id from public.participation_records where signup_id=$1`, [s]));
const correct = async (who, s, expected, h, why = WHY, ev = EV) => as(who, `select public.admin_correct_attendance($1,$2,$3,$4,$5)`, [await recId(s), expected, h, why, ev]);
const backdate = async (sql) => { await db.exec(`begin; set local session_replication_role = replica; ${sql}; commit;`); };
const eff = async (who) => Number(val(await as(who, `select coalesce(sum(hours),0) from public.participation_effective where volunteer_id=$1`, [uid[who]])));
for (const who of ['o1', 'c1', 'v1', 'o2']) refused(`R1-${who}`, 'non-admins refused', await resolve(who, s1, true, 1), 'WK_FORBIDDEN');
refused('R2', 'anonymous refused', await run('anon', null, `select public.admin_resolve_attendance($1,true,1,'x','x')`, [s1]), 'permission denied');
refused('R3', 'a reason is required', await resolve('admin', s1, true, 1, '   '), 'WK_REASON_REQUIRED');
refused('R3a', 'supporting evidence is required', await resolve('admin', s1, true, 1, WHY, null), 'WK_EVIDENCE_REQUIRED');
refused('R3b', 'evidence of a few characters is refused', await resolve('admin', s1, true, 1, WHY, 'ok'), 'WK_EVIDENCE_REQUIRED');
refused('R4', 'an admin who is staff of that organization is refused', await resolve('admin2', s1, true, 1), 'WK_CONFLICT_OF_INTEREST');
refused('R5', 'an admin cannot confirm their own hours', await resolve('admin', ownByAdmin, true, 1), 'WK_SELF_VERIFICATION');
refused('R6', 'not more than the shift length', await resolve('admin', s1, true, 99), 'WK_INVALID_HOURS');
refused('R7', 'not zero', await resolve('admin', s1, true, 0), 'WK_INVALID_HOURS');
refused('R7a', 'hours are never assumed', await resolve('admin', s1, true, null), 'WK_INVALID_HOURS');
refused('R8', 'unknown sign-up', await resolve('admin', K(1), true, 1), 'WK_SIGNUP_NOT_FOUND');
refused('R9', 'a future shift', await resolve('admin', sFuture, true, 1), 'WK_SHIFT_NOT_ENDED');
refused('R10', 'a waitlisted place', await resolve('admin', await mkSign(past, 'v5', 'waitlisted'), true, 1), 'WK_INVALID_STATE');
refused('R11', 'a cancelled shift', await resolve('admin', sGone, true, 1), 'WK_SHIFT_CANCELLED');
check('R11a', 'nothing was awarded so far', val(await op(`select count(*)::int from public.participation_records`)) === 2);
const r12 = await resolve('admin', s1, true, 2.5); ok('R12', 'a shift that ended before the suspension is confirmed', r12);
check('R13', 'the volunteer has the hours', (await eff('v1')) === 2.5);
const rec = (await op(`select hours, verified_by, note from public.participation_records where signup_id=$1`, [s1])).rows[0];
check('R14', 'the record names the administrator and says so', rec.verified_by === uid.admin && /platform administrator/.test(rec.note), rec);
check('R15', 'the volunteer is notified once', val(await op(`select count(*)::int from public.notifications where user_id=$1 and kind='hours_verified'`, [uid.v1])) === 1);
refused('R16', 'no second record (double submit)', await resolve('admin', s1, true, 2), 'WK_ALREADY_RECORDED');
ok('R17', 'the 7-day window does not cost hours: 20-day-old shift', await resolve('admin', s4, true, 3));
ok('R19', 'no deadline while suspended: 120-day-old shift', await resolve('admin', s5, true, 1));
refused('R20', 'an earlier record is not overwritten', await resolve('admin', s3, true, 3), 'WK_ALREADY_RECORDED');
refused('R21', 'nor turned into a no-show', await resolve('admin', s3, false, null), 'WK_ALREADY_RECORDED');
check('R22', 'earlier attendance still identical', val(await op(histSql, [s3])) === history);
for (const [id, sql] of [['R23', `update public.participation_records set hours=1 where signup_id=$1`], ['R24', `delete from public.participation_records where signup_id=$1`]]) {
  check(id, 'records stay append-only even for the operator', !(await op(sql, [s3])).ok); check(id + 'a', 'and for an administrator', !(await as('admin', sql, [s3])).ok);
}
const log = (await op(`select actor_id, org_id, details from public.audit_logs where action='resolve_attendance' and entity_id=$1`, [s1])).rows;
check('R25', 'audited with actor, change, reason and evidence', log.length === 1 && log[0].actor_id === uid.admin && log[0].org_id === null && log[0].details.reason === WHY && log[0].details.evidence === EV && log[0].details.from === 'confirmed', log);
check('R26', 'a refused attempt leaves no audit entry', val(await op(`select count(*)::int from public.audit_logs where action='resolve_attendance'`)) === 3);
const q = await as('admin', `select * from public.admin_attendance_queue($1)`, [A]);
check('R29', 'the administrator’s queue lists unresolved past sign-ups with the rule', q.ok && q.rows.length > 0 && q.rows.every((r) => r.rule === 'ok' || r.rule.startsWith('WK_')) && !q.rows.some((r) => r.signup_id === s1 || r.signup_id === sFuture || r.signup_id === sGone), q);
refused('R30', 'the queue is for administrators only', await as('o1', `select * from public.admin_attendance_queue($1)`, [A]), 'WK_FORBIDDEN');
refused('R31', 'so is the history', await as('v1', `select public.admin_attendance_history($1)`, [s1]), 'WK_FORBIDDEN');

// A shift completed during a suspension (the suspension is moved back 5.5 days)
await backdate(`update public.audit_logs set occurred_at = now() - interval '132 hours' where id = (select max(id) from public.audit_logs where entity_type='organizations' and entity_id='${A}' and details->'status'->>'to'='suspended')`);
const during = await mkShift(openA, A, -24 * 5), sDuring = await mkSign(during, 'v2'), sDuring2 = await mkSign(during, 'v5');
const straddle = await mkShift(openA, A, -133, 3), sStr = await mkSign(straddle, 'v6'); // starts before, ends after the suspension began
refused('R27', 'not resolvable while the organization is still suspended', await resolve('admin', sDuring, true, 1), 'WK_SHIFT_DURING_SUSPENSION');
refused('R27a', 'nor one that only ended during it', await resolve('admin', sStr, true, 1), 'WK_SHIFT_DURING_SUSPENSION');
check('R28', 'the queue says why', (await as('admin', `select rule, during_suspension d from public.admin_attendance_queue($1) where signup_id=$2`, [A, sDuring])).rows?.[0]?.rule === 'WK_SHIFT_DURING_SUSPENSION');

// ---- reinstated
await setOrg('verified');
ok('V1', 'reinstating restores applicants', await orgApps('o1')); ok('V2', 'and the roster', await roster('o1'));
check('V3', 'reinstating awards nothing by itself', val(await op(`select count(*)::int from public.participation_records where signup_id in ($1,$2,$3)`, [sDuring, sDuring2, sStr])) === 0 && (await n('o1', 'public.participation_records where org_id=$1', [A])) === 5);
check('V4', 'organization staff cannot read the administrators’ reasons or evidence in the log', (await n('o1', `public.audit_logs where action in ('resolve_attendance','correct_attendance')`)) === 0);
for (const [i, s] of [['a', sDuring], ['b', sStr]]) refused('V4' + i, 'staff can never record a shift that touched the suspension', await attend('o1', s), 'WK_SHIFT_DURING_SUSPENSION');
refused('V4c', 'and the administrator needs evidence', await resolve('admin', sDuring, true, 1, WHY, ''), 'WK_EVIDENCE_REQUIRED');
ok('V4d', 'after reinstatement an administrator may confirm it with evidence', await resolve('admin', sDuring, true, 2));
ok('V4e', 'or record that the volunteer did not attend', await resolve('admin', sDuring2, false, null));
check('V4f', 'only the confirmed one has hours', val(await op(`select count(*)::int from public.participation_records where signup_id in ($1,$2,$3)`, [sDuring, sDuring2, sStr])) === 1);
const pastV = await mkShift(openA, A, -24 * 30), sV = await mkSign(pastV, 'v6'), ancientV = await mkShift(openA, A, -24 * 100), sAnc = await mkSign(ancientV, 'v6');
const extV = await mkShift(openA, A, -24 * 94), sExt = await mkSign(extV, 'v6');
ok('V5', 'organization active: administrators may resolve up to 90 days', await resolve('admin', sV, true, 1));
refused('V6', 'organization active: not after 90 days', await resolve('admin', sAnc, true, 1), 'WK_ATTENDANCE_WINDOW_CLOSED');
ok('V6a', 'a suspension inside the 90 days restarts them at reinstatement', await resolve('admin', sExt, true, 1));
const recent = await mkShift(openA, A, -24 * 6), sRec = await mkSign(recent, 'v3');
ok('V7', 'staff record a no-show (shift before the suspension, inside 7 days)', await as('o1', `select public.record_attendance($1,false,null,null)`, [sRec]));
refused('V8', 'staff cannot reverse it', await attend('o1', sRec), 'WK_ALREADY_RECORDED');
refused('V9', 'a no-show again changes nothing', await resolve('admin', sRec, false, null), 'WK_ALREADY_RECORDED');
ok('V10', 'an administrator can reverse a wrong no-show', await resolve('admin', sRec, true, 2));
const rev = (await op(`select c.kind, c.hours_delta, c.previous_recorded_by, x.reason, x.evidence from public.attendance_corrections c join public.attendance_correction_notes x on x.correction_id = c.id where c.signup_id=$1`, [sRec])).rows;
check('V10a', 'and the original no-show is kept in an append-only entry', rev.length === 1 && rev[0].kind === 'no_show_reversed' && Number(rev[0].hours_delta) === 0 && rev[0].previous_recorded_by === uid.o1 && rev[0].evidence === EV, rev);
check('V11', 'the volunteer’s earlier hours are added to, not replaced', (await eff('v3')) === 4);
const sNo = await mkSign(await mkShift(openA, A, -24 * 8), 'v3');
ok('V12', 'an administrator can record a no-show', await resolve('admin', sNo, false, null));
check('V13', 'a no-show creates no hours', val(await op(`select count(*)::int from public.participation_records where signup_id=$1`, [sNo])) === 0);
const t1 = await mkShift(openA, A, -24 * 9), t2 = await mkShift(openA, A, -24 * 9);
const o1s = await mkSign(t1, 'v4', 'no_show'); await mkSign(t2, 'v4', 'attended');
check('V14', 'overlapping attendance is refused by the existing constraint', !(await resolve('admin', o1s, true, 1)).ok);
check('V15', 'and leaves the sign-up unchanged, with no correction entry', val(await op(`select status::text from public.signups where id=$1`, [o1s])) === 'no_show' && val(await op(`select count(*)::int from public.attendance_corrections where signup_id=$1`, [o1s])) === 0);

// ---- 4. compensating corrections (record s3: 2 hours, recorded by staff; shift length 3)
const raw3 = async () => Number(val(await op(`select hours from public.participation_records where signup_id=$1`, [s3])));
const stats = async () => (await run('anon', null, `select public.platform_stats() s`)).rows[0].s;
const imp = async (who) => val(await as(who, `select public.my_impact()`));
const st0 = await stats(), im0 = await imp('v3');
for (const who of ['o1', 'c1', 'v3', 'o2']) refused(`C1-${who}`, 'non-admins refused', await correct(who, s3, 2, 1), 'WK_FORBIDDEN');
refused('C2', 'anonymous refused', await run('anon', null, `select public.admin_correct_attendance($1,2,1,'x','x')`, [await recId(s3)]), 'permission denied');
refused('C3', 'reason required', await correct('admin', s3, 2, 1, 'short'), 'WK_REASON_REQUIRED');
refused('C4', 'evidence required', await correct('admin', s3, 2, 1, WHY, null), 'WK_EVIDENCE_REQUIRED');
refused('C5', 'staff administrator refused', await correct('admin2', s3, 2, 1), 'WK_CONFLICT_OF_INTEREST');
refused('C6', 'above the shift length refused', await correct('admin', s3, 2, 3.5), 'WK_INVALID_HOURS');
refused('C7', 'negative refused', await correct('admin', s3, 2, -1), 'WK_INVALID_HOURS');
refused('C8', 'more than two decimals refused', await correct('admin', s3, 2, 1.234), 'WK_INVALID_HOURS');
refused('C9', 'no change refused', await correct('admin', s3, 2, 2), 'WK_INVALID_INPUT');
refused('C10', 'unknown record refused', await as('admin', `select public.admin_correct_attendance($1,2,1,$2,$3)`, [K(2), WHY, EV]), 'WK_SIGNUP_NOT_FOUND');
refused('C11', 'a stale value is refused', await correct('admin', s3, 1, 0.5), 'WK_CORRECTION_CONFLICT');
refused('C12', 'a record older than the window is refused', await correct('admin', s5, 1, 0.5), 'WK_ATTENDANCE_WINDOW_CLOSED');
check('C13', 'refused attempts add nothing', val(await op(`select count(*)::int from public.attendance_corrections where kind='hours'`)) === 0);
ok('C14', 'over-recorded hours are reduced', await correct('admin', s3, 2, 0.5));
check('C15', 'the original record is untouched', val(await op(histSql, [s3])) === history && (await raw3()) === 2);
check('C16', 'the corrected value shows for the volunteer, staff and administrators', (await eff('v3')) === 2.5
  && Number(val(await as('o1', `select hours from public.participation_effective where signup_id=$1`, [s3]))) === 0.5 && Number(val(await as('admin', `select hours from public.participation_effective where signup_id=$1`, [s3]))) === 0.5);
refused('C17', 'double submit is refused', await correct('admin', s3, 2, 0.5), 'WK_CORRECTION_CONFLICT');
check('C18', 'the volunteer is told the change and the reason, not the evidence', (await op(`select body from public.notifications where user_id=$1 and kind='hours_corrected'`, [uid.v3])).rows.map((r) => r.body).join().includes(WHY) && !(await op(`select body from public.notifications where user_id=$1 and kind='hours_corrected'`, [uid.v3])).rows.map((r) => r.body).join().includes(EV));
const st1 = await stats(), im1 = await imp('v3');
check('C19', 'totals follow: homepage, impact, dashboard, roster, participation list', Number(st0.verified_hours) - Number(st1.verified_hours) === 1.5 && Number(im0.verified_hours) - Number(im1.verified_hours) === 1.5
  && Number((await as('v3', `select hours from public.my_participation() where participation_id=$1`, [await recId(s3)])).rows[0].hours) === 0.5
  && Number((await as('o1', `select hours from public.get_shift_roster($1) where signup_id=$2`, [past, s3])).rows[0].hours) === 0.5, { st0, st1, im0, im1 });
const dash = async () => val(await as('o1', `select public.org_dashboard($1) d`, [A]));
const dash1 = await dash();
ok('C20', 'an incorrect attendance is reversed (0 hours)', await correct('admin', s3, 0.5, 0));
const im2 = await imp('v3'), st2 = await stats();
check('C21', 'a reversed attendance leaves the record list, certificates and counts', (await as('v3', `select * from public.my_participation() where participation_id=$1`, [await recId(s3)])).rows.length === 0
  && im2.shifts_attended === im1.shifts_attended - 1 && (await n('v3', 'public.participation_effective where signup_id=$1', [s3])) === 0 && Number(st1.verified_hours) - Number(st2.verified_hours) === 0.5);
check('C22', 'the original is still there and unchanged', val(await op(histSql, [s3])) === history && val(await op(`select status::text from public.signups where id=$1`, [s3])) === 'attended');
refused('C23', 'a reversed attendance cannot be used for feedback', await as('v3', `select public.submit_feedback($1,5,'x')`, [await recId(s3)]), 'WK_PARTICIPATION_NOT_FOUND');
const dash2 = await dash();
check('C24', 'the dashboard no longer counts it as attended, nor as a no-show', dash2.attended === dash1.attended - 1 && dash2.no_show === dash1.no_show && Number(dash1.verified_hours) - Number(dash2.verified_hours) === 0.5, { dash1, dash2 });
check('C24a', 'a reversed record stays in the administrators’ list with 0 hours', Number((await as('admin', `select current_hours h from public.admin_attendance_records($1) where signup_id=$2`, [A, s3])).rows?.[0]?.h) === 0);
ok('C25', 'a mistaken correction is itself corrected (under-recorded hours can rise to the shift length)', await correct('admin', s3, 0, 3));
check('C26', 'the history is complete and in order', (await op(`select string_agg(hours_before||'>'||hours_after, ' ' order by seq) v from public.attendance_corrections where signup_id=$1`, [s3])).rows[0].v === '2.00>0.50 0.50>0.00 0.00>3.00');
ok('C27', 'feedback is possible again', await as('v3', `select public.submit_feedback($1,5,'x')`, [await recId(s3)]));
for (const [id, sql] of [['C28', `update public.attendance_corrections set created_at = created_at`], ['C29', `delete from public.attendance_corrections`]]) {
  const r = await op(sql); check(id, 'corrections are append-only even for the operator', !r.ok && r.msg.includes('WK_APPEND_ONLY'), r);
}
check('C30', 'nor truncated, even together with the notes', !(await op(`truncate public.attendance_corrections cascade`)).ok);
for (const who of ['admin', 'o1', 'v3']) check(`C31-${who}`, 'nobody can insert a correction directly', !(await as(who, `insert into public.attendance_corrections (participation_id) values ($1)`, [await recId(s3)])).ok);
check('C32', 'the volunteer sees own corrections and reasons', (await as('v3', `select n.reason, c.hours_after from public.attendance_corrections c join public.attendance_correction_notes n on n.correction_id = c.id`)).rows?.length === 4);
check('C33', 'other volunteers and organizations see none', (await as('v1', `select id from public.attendance_corrections`)).rows?.length === 0 && (await as('o2', `select id from public.attendance_corrections`)).rows?.length === 0);
for (const who of ['v3', 'o1', 'c1', 'o2', 'admin']) check(`C34-${who}`, 'evidence and the administrator’s identity are not readable directly', !(await as(who, `select evidence from public.attendance_correction_notes`)).ok && !(await as(who, `select corrected_by from public.attendance_corrections`)).ok && !(await as(who, `select * from public.attendance_correction_notes`)).ok);
// ---- 5. reasons and evidence stay private from organization staff (owner decision)
const notes = async (who) => (await as(who, `select reason from public.attendance_correction_notes`));
const pub = val(await op(`select status::text from public.organizations where id=$1`, [A]));
check('D1', 'the organization is active in these checks', pub === 'verified');
for (const who of ['o1', 'c1']) {
  const r = await notes(who); check(`D2-${who}`, 'active staff read no reason (0 rows)', r.ok && r.rows.length === 0, r);
  check(`D3-${who}`, 'not by filtering on a known correction or volunteer', (await as(who, `select reason from public.attendance_correction_notes where volunteer_id=$1 or correction_id in (select id from public.attendance_corrections)`, [uid.v3])).rows?.length === 0);
  check(`D4-${who}`, 'not by joining from the corrections they can see', (await as(who, `select n.reason from public.attendance_corrections c join public.attendance_correction_notes n on n.correction_id=c.id`)).rows?.length === 0);
  const c = await as(who, `select hours_before, hours_after from public.attendance_corrections where org_id=$1`, [A]); check(`D5-${who}`, 'they still see the corrected numbers', c.ok && c.rows.length > 0, c);
  check(`D6-${who}`, 'the corrections table has no reason or evidence column at all', !(await as(who, `select reason from public.attendance_corrections`)).ok && !(await as(who, `select evidence from public.attendance_corrections`)).ok);
  check(`D7-${who}`, 'nor does anything they can call: roster, applicants, dashboard, audit log, feedback', !JSON.stringify([(await roster(who)).rows, (await orgApps(who)).rows, (await as(who, `select public.org_dashboard($1)`, [A])).rows, (await as(who, `select * from public.audit_logs`)).rows, (await as(who, `select * from public.org_feedback($1)`, [A])).rows, (await as(who, `select * from public.participation_effective`)).rows, (await as(who, `select * from public.participation_records`)).rows, (await as(who, `select * from public.notifications`)).rows]).match(new RegExp(WHY + '|' + EV)));
  refused(`D8-${who}`, 'administrator history refused', await as(who, `select public.admin_attendance_history($1)`, [s3]), 'WK_FORBIDDEN');
}
check('D9', 'the corrected hours staff see are right', Number(val(await as('o1', `select hours from public.participation_effective where signup_id=$1`, [s3]))) === 3 && Number(val(await as('o1', `select hours from public.get_shift_roster($1) where signup_id=$2`, [past, s3]))) === 3);
check('D10', 'the volunteer reads the reasons of own corrections only', (await notes('v3')).rows?.length === 4 && (await as('v3', `select distinct volunteer_id from public.attendance_correction_notes`)).rows.every((r) => r.volunteer_id === uid.v3));
for (const who of ['v1', 'v2', 'o2']) check(`D11-${who}`, 'others read none', (await notes(who)).rows?.length === 0);
check('D12', 'anonymous refused', !(await run('anon', null, `select reason from public.attendance_correction_notes`)).ok);
check('D13', 'platform administrators read all reasons, and evidence through the history', (await notes('admin')).rows?.length === val(await op(`select count(*)::int from public.attendance_corrections`)) && JSON.stringify(val(await as('admin', `select public.admin_attendance_history($1)`, [s3]))).includes(EV));
for (const who of ['admin', 'o1', 'v3']) check(`D14-${who}`, 'nobody can write notes directly', !(await as(who, `insert into public.attendance_correction_notes (correction_id, volunteer_id, reason, evidence) values ($1,$2,'xxxxxxxxxxxx','xxxxxxxxxxxx')`, [K(9), uid.v3])).ok);
for (const [id, sql] of [['D15', `update public.attendance_correction_notes set reason='changed later'`], ['D16', `delete from public.attendance_correction_notes`], ['D17', `truncate public.attendance_correction_notes`]]) { const r = await op(sql); check(id, 'notes are append-only even for the operator', !r.ok && r.msg.includes('WK_APPEND_ONLY'), r); }
check('D18', 'every correction has exactly one note', val(await op(`select (select count(*) from public.attendance_corrections) = (select count(*) from public.attendance_correction_notes)`)) === true);
check('D19', 'a note cannot be attached to another volunteer', await (async () => { const r = await op(`with c as (insert into public.attendance_corrections (participation_id, seq, signup_id, org_id, volunteer_id, kind, hours_before, hours_delta, hours_after, corrected_by) select pr.id, 99, pr.signup_id, pr.org_id, pr.volunteer_id, 'hours', 2, -1, 1, $2 from public.participation_records pr where pr.volunteer_id <> $1 and pr.volunteer_id <> $2 limit 1 returning id)
  insert into public.attendance_correction_notes (correction_id, volunteer_id, reason, evidence) select id, $1, 'xxxxxxxxxxxx','xxxxxxxxxxxx' from c`, [uid.v1, uid.admin]); return !r.ok && /foreign key/.test(r.msg); })());
// A volunteer who later joins the staff: own reasons only, not the organization's.
await must(op(`insert into public.org_members (org_id,user_id,role) values ($1,$2,'org_admin')`, [A, uid.v2]), 'v2 joins staff');
check('D20', 'a volunteer who became staff sees no other person’s reasons', (await notes('v2')).rows?.length === 0 && (await as('v2', `select id from public.attendance_corrections`)).rows.length > 0);
await must(op(`delete from public.org_members where org_id=$1 and user_id=$2`, [A, uid.v2]), 'v2 leaves');
check('D21', 'row security is on for both tables, and neither is readable by the public', val(await op(`select count(*)::int from pg_class where relnamespace='public'::regnamespace and relname in ('attendance_corrections','attendance_correction_notes') and relrowsecurity`)) === 2
  && val(await op(`select not has_table_privilege('anon','public.attendance_correction_notes','select') and not has_column_privilege('authenticated','public.attendance_correction_notes','evidence','select') and not has_any_column_privilege('anon','public.attendance_correction_notes','select')`)) === true);
check('C35', 'anonymous reads neither table nor view', !(await run('anon', null, `select 1 from public.attendance_corrections`)).ok && !(await run('anon', null, `select 1 from public.participation_effective`)).ok);
const hist = val(await as('admin', `select public.admin_attendance_history($1)`, [s3]));
check('C36', 'administrators see the original, the current value and the evidence', Number(hist.record.original_hours) === 2 && Number(hist.record.current_hours) === 3 && hist.corrections.length === 3 && hist.corrections[0].evidence === EV, hist);
for (const who of ['o1', 'c1', 'v3', 'o2']) refused(`C36a-${who}`, 'the record list is for administrators only', await as(who, `select * from public.admin_attendance_records($1)`, [A]), 'WK_FORBIDDEN');
refused('C36b', 'anonymous refused', await run('anon', null, `select * from public.admin_attendance_records($1)`, [A]), 'permission denied');
const list = await as('admin', `select * from public.admin_attendance_records($1)`, [A]);
const l3 = list.rows?.find((r) => r.signup_id === s3);
check('C36c', 'the list shows original and corrected hours', Number(l3?.original_hours) === 2 && Number(l3?.current_hours) === 3 && Number(l3?.corrections) === 3 && l3?.rule === 'ok', l3);
check('C36d', 'and only that organization', list.rows?.length === val(await op(`select count(*)::int from public.participation_records where org_id=$1`, [A])));
check('C37', 'every correction is audited', val(await op(`select count(*)::int from public.audit_logs where action='correct_attendance' and org_id is null`)) === 3);
check('C38', 'a volunteer’s view shows only own rows', (await as('v3', `select distinct volunteer_id from public.participation_effective`)).rows.every((r) => r.volunteer_id === uid.v3));
const s2id = await recId(s2);
await suspendUser('c1', true); check('C39', 'a suspended person sees no corrections or reasons', (await as('c1', `select id from public.attendance_corrections`)).rows?.length === 0 && (await notes('c1')).rows?.length === 0); await suspendUser('c1', false);
await setOrg('suspended');
check('C40', 'staff of a suspended organization see no corrections, reasons or corrected hours', (await as('o1', `select id from public.attendance_corrections`)).rows?.length === 0 && (await notes('o1')).rows?.length === 0 && (await n('o1', 'public.participation_effective where org_id=$1', [A])) === 0);
ok('C41', 'while suspended again, earlier records can be corrected', await as('admin', `select public.admin_correct_attendance($1,1,0.5,$2,$3)`, [s2id, WHY, EV]));
await setOrg('verified');
check('C42', 'two suspensions: a shift in the first one still cannot be recorded by staff', !(await attend('o1', sStr)).ok && (await attend('o1', sStr)).msg.includes('WK_SHIFT_DURING_SUSPENSION'));
check('C43', 'sum check: raw hours + corrections = corrected hours', val(await op(`select (select sum(hours) from public.participation_records) + (select coalesce(sum(hours_delta),0) from public.attendance_corrections) = (select sum(hours) from public.participation_effective)`)) === true);

// ---- rollback
const total = val(await op(`select count(*)::int||':'||sum(hours) from public.participation_records`));
const rb = readFileSync(join(root, 'proposals', 'wk17_suspension_access_rollback.sql'), 'utf8');
let blocked = ''; try { await db.exec('begin;\n' + rb + '\ncommit;'); } catch (e) { blocked = e.message; await db.exec('rollback'); }
check('B0', 'rollback refuses while corrections exist (no history is lost)', blocked.includes('WK17_ROLLBACK_BLOCKED'), blocked);
check('B0a', 'and changes nothing', val(await op(`select count(*)::int from public.attendance_corrections`)) === 5 && val(await op(`select count(*)::int from public.attendance_correction_notes`)) === 5 && (await as('admin', `select public.admin_attendance_history($1)`, [s3])).ok);
// A database without corrections, with one confirmed record
const { db: d2 } = await freshDb(join(root, 'migrations'));
await d2.exec(wk18);
const m2 = async () => (await d2.query(`select string_agg(x, ',' order by x) v from (select proname||md5(pg_get_functiondef(oid)) x from pg_proc where pronamespace='public'::regnamespace
  union all select policyname||md5(coalesce(qual,'')||coalesce(with_check,'')) from pg_policies where schemaname='public' union all select relname||relkind::text from pg_class where relnamespace='public'::regnamespace) q`)).rows[0].v;
const g2s = async () => (await d2.query(grantsSql)).rows[0];
const b2 = await m2(), gr = JSON.stringify(await g2s()), prop = readFileSync(join(root, 'proposals', 'wk17_suspension_access.sql'), 'utf8');
await d2.exec('begin;\n' + prop + '\ncommit;'); await d2.exec('begin;\n' + rb + '\ncommit;');
check('B1', 'rollback restores every function, policy and relation exactly', (await m2()) === b2);
check('B2', 'records in the first database are all still there', val(await op(`select count(*)::int||':'||sum(hours) from public.participation_records`)) === total && val(await op(histSql, [s3])) === history);
check('B3', 'grants back to the original', JSON.stringify(await g2s()) === gr);
await d2.exec('begin;\n' + prop + '\ncommit;'); check('B4', 'it can be applied again after a rollback', true);

const pass = results.filter((r) => r.pass).length;
for (const r of results) console.log(`${r.pass ? 'PASS' : 'FAIL'} ${r.id} ${r.desc}${r.detail ? ' :: ' + r.detail : ''}`);
console.log(`\n${pass}/${results.length} passed`);
process.exit(pass === results.length ? 0 : 1);
