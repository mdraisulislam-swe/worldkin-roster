// Local-only checks for supabase/proposals/wk30_moderation_conflict.sql (NOT applied to any live database).
// Usage: node wk30_proposal_tests.mjs <repo>/supabase      (the administrators below exist only in this throwaway database)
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
    const r = await db.query(sql, p); await db.exec('commit'); return { ok: true, rows: r.rows };
  } catch (e) { await db.exec('rollback'); return { ok: false, msg: e.message }; }
}
const as = (n, s, p) => run('authenticated', uid[n], s, p), op = (s, p) => run(null, null, s, p);
const val = (r) => (r.ok && r.rows[0] ? Object.values(r.rows[0])[0] : undefined);
const check = (id, desc, cond, d) => results.push({ id, pass: !!cond, desc, detail: cond ? '' : JSON.stringify(d ?? null).slice(0, 220) });
const refused = (id, d, r, c) => check(id, d, !r.ok && r.msg.includes(c), r), allowed = (id, d, r) => check(id, d, r.ok, r);
const must = async (r, w) => { const x = await r; if (!x.ok) { console.log('SETUP FAILED', w, x.msg); process.exit(1); } return x; };
const tx = async (s) => { try { await db.exec('begin;\n' + s + '\ncommit;'); return ''; } catch (e) { await db.exec('rollback'); return e.message; } };
const snap = async () => JSON.stringify((await db.query(`select oid::regprocedure::text x, md5(pg_get_functiondef(oid))||coalesce(proacl::text,'') y from pg_proc where pronamespace='public'::regnamespace and prokind='f' union all select tgrelid::regclass::text||tgname, pg_get_triggerdef(oid) from pg_trigger where not tgisinternal union all select policyname, tablename||coalesce(qual,'') from pg_policies order by 1,2`)).rows);
const raw = (s) => db.exec(`set session_replication_role = replica; ${s}; set session_replication_role = default;`);
const C = 'WK_MODERATION_CONFLICT';

for (const u of ['x', 'y', 'o1', 'v1', 'v2']) uid[u] = val(await must(op(`insert into auth.users (email, raw_user_meta_data, email_confirmed_at) values ($1,$2,now()) returning id`, [`${u}@wk.test`, { full_name: u }]), u));
const role = (u, r) => op(`update public.profiles set platform_role=$2 where id=$1`, [uid[u], r]);
await must(role('x', 'platform_admin'), 'x'); await must(role('y', 'platform_admin'), 'y');
const A = val(await must(as('o1', `select public.create_organization('org-a','org-a','health','BD','d',null)`), 'org')); await must(as('x', `select public.review_organization($1,'verified',null)`, [A]), 'verify');
const join1 = (u) => op(`insert into public.org_members (org_id,user_id,role) values ($1,$2,'coordinator')`, [A, uid[u]]), leave = (u) => as('o1', 'select public.remove_org_member($1,$2)', [A, uid[u]]);
let n = 0;
const listing = async (by = 'o1') => val(await must(op(`insert into public.opportunities (country_code,city,org_id,title,description,cause,status,created_by) values ('BD','Dhaka',$1,$2,'A description long enough for the check.','health','published',$3) returning id`, [A, `Listing ${++n}`, uid[by]]), 'opp'));
const complain = async (u, org = null, opp = null) => val(await must(as(u, 'select public.submit_complaint($1,$2,$3,$4)', ['Subject', 'A description long enough.', org, opp]), 'complaint'));
const review = async () => { const o = await listing(), s = val(await must(op(`insert into public.shifts (opportunity_id,org_id,starts_at,ends_at,capacity,waitlist_limit,created_by) values ($1,$2,now()+make_interval(hours=>$3),now()+make_interval(hours=>$3+2),5,5,$4) returning id`, [o, A, 24 + n * 4, uid.o1]), 'shift')); await must(as('v1', 'select public.join_shift($1,gen_random_uuid())', [s]), 'join'); await raw(`update public.shifts set starts_at=now()-interval '3 hours', ends_at=now()-interval '1 hour' where id='${s}'`); const g = val(await op('select id from public.signups where shift_id=$1', [s])); await must(as('o1', 'select public.record_attendance($1,true,1,null)', [g]), 'att'); return val(await must(as('v1', 'select public.submit_feedback((select id from public.participation_records where signup_id=$1),1,$2)', [g, 'Not good']), 'fb')); };
const answer = (u, c, st = 'resolved') => as(u, 'select public.respond_complaint($1,$2::public.complaint_status,$3)', [c, st, 'An answer.']), close = (u, o) => as(u, 'select public.admin_moderate_opportunity($1,$2)', [o, 'A reason.']), hide = (u, f, st = 'hidden') => as(u, 'select public.moderate_feedback($1,$2::public.feedback_status,$3)', [f, st, 'A reason.']);

// Decisions made before the rules.
const c0 = await complain('v1', A), f0 = await review(), l0 = await listing(); await must(join1('x'), 'x'); for (const r of [answer('x', c0), hide('x', f0), close('x', l0)]) await must(r, 'before'); await must(leave('x'), 'l'); await raw(`update public.audit_logs set occurred_at=now()-interval '9 days' where action='delete' and entity_type='org_members'`);
const keep = async () => JSON.stringify([(await db.query(`select * from public.complaints where id='${c0}'`)).rows, (await db.query(`select * from public.feedback where id='${f0}'`)).rows, (await db.query(`select * from public.opportunities where id='${l0}'`)).rows]), k0 = await keep(), base = await snap();
check('P1', 'applies, rolls back exactly, applies again', (await tx(prop('wk30_moderation_conflict.sql'))) === '' && (await tx(prop('wk30_moderation_conflict_rollback.sql'))) === '' && (await snap()) === base && (await tx(prop('wk30_moderation_conflict.sql'))) === '');
check('P2', 'earlier decisions are unchanged', (await keep()) === k0);
check('P3', 'helpers cannot be called by the app; the request only by signed-in people; the table is read-only', val(await op(`select bool_and(not has_function_privilege('authenticated',oid,'execute') and not has_function_privilege('anon',oid,'execute')) and (select has_function_privilege('authenticated','public.escalate_moderation(text,uuid,text)','execute') and not has_function_privilege('anon','public.escalate_moderation(text,uuid,text)','execute') and not has_table_privilege('authenticated','public.moderation_escalations','insert,update,delete')) and count(*)=3 from pg_proc where proname in ('_moderation_involved','_independent_admins','tg_moderation_conflict')`)) === true);

// ---- complaints
const own = await complain('x'); refused('C1', 'not the own complaint', await answer('x', own), C); refused('C2', 'not even to start reading it', await answer('x', own, 'in_review'), C); check('C3', 'it stays pending', val(await op('select status::text from public.complaints where id=$1', [own])) === 'open'); allowed('C4', 'another administrator can', await answer('y', own));
const cOrg = await complain('v1', A), cOpp = await complain('v1', null, await listing()), cNone = await complain('v2');
await must(join1('x'), 'join'); for (const [id, c] of [['C5', cOrg], ['C6', cOpp]]) refused(id, 'not about the own organization, named directly or by its listing', await answer('x', c), C);
check('C7', 'a refusal writes no decision and no notice', val(await op(`select (select count(*) from public.audit_logs where action='respond' and entity_id=any($1::uuid[]))::int + (select count(*) from public.complaints where id=any($1::uuid[]) and (handled_by is not null or admin_response is not null))::int`, [[cOrg, cOpp]])) === 0);
allowed('C8', 'an unrelated complaint is possible', await answer('x', cNone)); allowed('C9', 'an independent administrator decides', await answer('y', cOrg)); check('C10', 'and it is in the audit log', val(await op(`select count(*)::int from public.audit_logs where action='respond' and entity_id=$1 and actor_id=$2`, [cOrg, uid.y])) === 1);
await must(leave('x'), 'leave'); refused('C11', 'leaving the organization does not help', await answer('x', cOpp), C); const later = await complain('v1', A); await raw(`update public.audit_logs set occurred_at=now()-interval '8 days' where action='delete' and entity_type='org_members'`); allowed('C12', 'a case that began after leaving is possible', await answer('x', later));
// ---- listings
await must(join1('x'), 'join'); const l1 = await listing(); refused('L1', 'not a listing of the own organization', await close('x', l1), C); check('L2', 'it stays open', val(await op('select status::text from public.opportunities where id=$1', [l1])) === 'published'); allowed('L3', 'an independent administrator can', await close('y', l1)); check('L4', 'in the audit log', val(await op(`select count(*)::int from public.audit_logs where entity_type='opportunities' and entity_id=$1 and actor_id=$2 and action='update'`, [l1, uid.y])) === 1);
const l2 = await listing(); allowed('L5', 'as staff, the normal close button still works', await as('x', `update public.opportunities set status='closed' where id=$1`, [l2])); const lY = await listing('y'); refused('L6', 'not a listing one created', await close('y', lY), C);
// ---- reviews
const f1 = await review(); refused('R1', 'not a review of the own organization', await hide('x', f1), C); allowed('R2', 'an independent administrator can', await hide('y', f1)); refused('R3', 'nor put it back', await hide('x', f1, 'published'), C);
await must(role('v1', 'platform_admin'), 'v1'); refused('R4', 'not the own review', await hide('v1', f1, 'published'), C); await must(role('v1', 'volunteer'), 'v1'); check('R5', 'in the audit log', val(await op(`select count(*)::int from public.audit_logs where action='moderate' and entity_id=$1`, [f1])) === 1);
// ---- direct calls
const c2 = await complain('v1', A); for (const [id, q] of [['D1', `update public.complaints set status='dismissed' where id='${c2}'`], ['D2', `update public.feedback set status='published' where id='${f1}'`], ['D3', `update public.opportunities set moderated_at=now() where id='${lY}'`], ['D4', `insert into public.moderation_escalations (kind,case_id,note,raised_by,independent_admins) values ('complaint','${c2}','long enough note','${uid.x}',9)`], ['D5', 'delete from public.moderation_escalations'], ['D6', `select public._moderation_involved('${uid.x}','complaint','${c2}')`]]) check(id, 'direct calls are refused', !(await as('x', q)).ok);
check('D7', 'the trigger holds even with table rights', await (async () => { await db.exec('grant select, update on public.complaints to authenticated; create policy t on public.complaints for update to authenticated using (true)'); const r = await as('x', `update public.complaints set status='dismissed' where id=$1`, [c2]); await db.exec('drop policy t on public.complaints; revoke update on public.complaints from authenticated'); return !r.ok && r.msg.includes(C); })());
check('D8', 'no change for others: volunteers and staff still cannot moderate', !(await answer('v1', c2)).ok && !(await hide('o1', f1)).ok && !(await close('o1', lY)).ok);
// ---- escalation
const esc = (u, k, c, t = 'Please decide independently.') => as(u, 'select public.escalate_moderation($1,$2,$3)', [k, c, t]);
refused('E1', 'only administrators', await esc('o1', 'complaint', c2), 'WK_FORBIDDEN'); refused('E2', 'a note is needed', await esc('x', 'complaint', c2, 'short'), 'WK_REASON_REQUIRED'); refused('E3', 'a finished case cannot be escalated', await esc('x', 'complaint', cOrg), 'WK_INVALID_STATE'); refused('E4', 'nor an unknown kind', await esc('x', 'other', c2), 'WK_INVALID_STATE');
const e1 = val(await must(esc('x', 'complaint', c2), 'e')); check('E5', 'one independent administrator is told, the one who asked is not', e1.independent_admins === 1 && val(await op(`select string_agg(user_id::text,',') from public.notifications where kind='moderation_escalated'`)) === uid.y);
const e2 = val(await must(esc('x', 'complaint', c2), 'e')); check('E6', 'asking again changes nothing and tells nobody again', e2.replayed === true && val(await op(`select count(*)::int from public.notifications where kind='moderation_escalated'`)) === 1 && val(await op('select count(*)::int from public.moderation_escalations')) === 1);
check('E7', 'in the audit log, not readable by the organization', val(await op(`select count(*)::int from public.audit_logs where action='escalate_moderation' and org_id is null and actor_id=$1`, [uid.x])) === 1 && (await as('o1', `select 1 from public.audit_logs where action='escalate_moderation'`)).rows.length === 0);
check('E8', 'administrators see it; others do not', (await as('y', 'select 1 from public.moderation_escalations')).rows.length === 1 && (await as('v1', 'select 1 from public.moderation_escalations')).rows.length === 0); refused('E8b', 'nobody can change or delete it', await op('delete from public.moderation_escalations'), 'WK_APPEND_ONLY');
await must(role('y', 'volunteer'), 'y'); const c3 = await complain('v1', A), e3 = val(await must(esc('x', 'complaint', c3), 'e')); check('E9', 'nobody independent: it says so', e3.independent_admins === 0); refused('E10', 'and the case stays pending', await answer('x', c3), C); check('E11', 'still open', val(await op('select status::text from public.complaints where id=$1', [c3])) === 'open');
await must(role('y', 'platform_admin'), 'y'); allowed('E12', 'once an independent administrator exists, they decide', await answer('y', c3)); await must(op(`update public.profiles set suspended_at=now() where id=$1`, [uid.y]), 'sus'); const c6 = await complain('v1', A), e4 = val(await must(esc('x', 'complaint', c6), 'e')); check('E13', 'a suspended administrator does not count', e4.independent_admins === 0, e4); await must(op(`update public.profiles set suspended_at=null where id=$1`, [uid.y]), 'sus');
{ const before = val(await op(`select count(*)::int from public.notifications where kind='moderation_escalated'`)), c7 = await complain('v1', A), e5 = val(await must(esc('y', 'complaint', c7), 'e')); check('E14', 'an independent administrator who asks is counted but not told about it', e5.independent_admins === 1 && val(await op(`select count(*)::int from public.notifications where kind='moderation_escalated'`)) === before); }
// ---- operator
const c4 = await complain('v1', A); await must(op(`update public.complaints set status='resolved', admin_response='By the owner' where id=$1`, [c4]), 'operator'); check('O1', 'a change by the operator is in the audit log', val(await op(`select count(*)::int from public.audit_logs where action='operator_moderation' and entity_id=$1 and actor_id is null and org_id is null`, [c4])) === 1);
// ---- with the others, rollback
let e = ''; for (const f of ['wk18_suspended_person_access', 'wk17_suspension_access', 'wk20_team_roles', 'wk21_trust', 'wk22_safety', 'wk23_private_reviews', 'wk24_records', 'wk25_profile_details', 'wk26_donor_requests', 'wk27_comms', 'wk28_staff_hours', 'wk29_correction_limit']) e += await tx(prop(`${f}.sql`)); check('T1', 'the other proposals apply after it', e === '', e);
const c5 = await complain('v1', A); refused('T2', 'the rule holds with them', await answer('x', c5), C); refused('T3', 'rollback stops while escalations exist', { ok: false, msg: await tx(prop('wk30_moderation_conflict_rollback.sql')) }, 'rollback stopped'); await raw('delete from public.moderation_escalations'); check('T4', 'and runs without them', (await tx(prop('wk30_moderation_conflict_rollback.sql'))) === ''); allowed('T5', 'after rollback the old behaviour is back', await answer('x', c5));

const pass = results.filter((r) => r.pass).length;
for (const r of results) if (!r.pass) console.log(`FAIL ${r.id} ${r.desc}${r.detail ? ' :: ' + r.detail : ''}`);
console.log(`\n${pass}/${results.length} passed`);
process.exit(pass === results.length ? 0 : 1);
