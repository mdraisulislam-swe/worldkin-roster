// Local-only checks for supabase/proposals/wk22_safety.sql (NOT applied to any live database).
// Usage: node wk22_proposal_tests.mjs <repo>/supabase
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { freshDb } from './apply.mjs';

const root = process.argv[2], prop = (f) => readFileSync(join(root, 'proposals', f), 'utf8');
const W22 = prop('wk22_safety.sql'), RB22 = prop('wk22_safety_rollback.sql');
const { db, failed, error } = await freshDb(join(root, 'migrations'));
if (failed) { console.log('MIGRATION FAILED', failed, error); process.exit(1); }
const results = [], uid = {};
async function run(role, sub, sql, p = [], undo = false) {
  await db.exec('begin');
  try {
    if (role) { await db.exec(`set local role ${role}`); await db.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify(sub ? { sub, role } : { role })]); }
    const r = await db.query(sql, p); await db.exec(undo ? 'rollback' : 'commit'); return { ok: true, rows: r.rows, affected: r.affectedRows };
  } catch (e) { await db.exec('rollback'); return { ok: false, msg: e.message }; }
}
const as = (n, s, p) => run('authenticated', uid[n], s, p), tryAs = (n, s, p) => run('authenticated', uid[n], s, p, true), anon = (s, p) => run('anon', null, s, p), op = (s, p) => run(null, null, s, p);
const val = (r) => (r.ok && r.rows[0] ? Object.values(r.rows[0])[0] : undefined);
const check = (id, desc, cond, d) => results.push({ id, pass: !!cond, desc, detail: cond ? '' : JSON.stringify(d ?? null).slice(0, 220) });
const ok = (id, d, r) => check(id, d, r.ok, r), refused = (id, d, r, c) => check(id, d, !r.ok && r.msg.includes(c), r);
const must = async (r, w) => { const x = await r; if (!x.ok) { console.log('SETUP FAILED', w, x.msg); process.exit(1); } return x; };
const tx = async (d, s) => { try { await d.exec('begin;\n' + s + '\ncommit;'); return ''; } catch (e) { await d.exec('rollback'); return e.message; } };
const defs = async (d) => JSON.stringify((await d.query(`select oid::regprocedure::text n, md5(pg_get_functiondef(oid)) h, proacl::text a from pg_proc where pronamespace='public'::regnamespace order by 1`)).rows);
const rel = async (d) => JSON.stringify((await d.query(`select policyname||coalesce(qual,'') x from pg_policies union all select relname||relkind::text||coalesce(relacl::text,'') from pg_class where relnamespace='public'::regnamespace union all select tgname::text from pg_trigger where not tgisinternal order by 1`)).rows);

for (const u of ['admin', 'admin2', 'o1', 'c1', 'o2', 'v1', 'v2', 'v3', 'v4']) uid[u] = val(await must(op(`insert into auth.users (email, raw_user_meta_data, email_confirmed_at) values ($1,$2,now()) returning id`, [`${u}@wk.test`, { full_name: u.toUpperCase() }]), u));
await must(op(`update public.profiles set platform_role='platform_admin' where id in ($1,$2)`, [uid.admin, uid.admin2]), 'admin');
const mkOrg = async (who, slug) => val(await must(as(who, `select public.create_organization($1,$1,'health','BD','d',null)`, [slug]), slug));
const A = await mkOrg('o1', 'org-a'), B = await mkOrg('o2', 'org-b'), R = await mkOrg('o1', 'org-r');
for (const o of [A, B]) await must(as('admin', `select public.review_organization($1,'verified',null)`, [o]), 'verify');
await must(as('admin', `select public.review_organization($1,'rejected','no documents')`, [R]), 'reject');
await must(op(`insert into public.org_members (org_id,user_id,role) values ($1,$2,'coordinator'),($1,$3,'coordinator')`, [A, uid.c1, uid.admin2]), 'members');
const mkOpp = async (org, mode) => val(await must(op(`insert into public.opportunities (country_code,city,org_id,title,description,cause,status,selection_mode,created_by) values ('BD','Dhaka',$1,'Role','A description long enough for the check.','health','published',$2::public.selection_mode,$3) returning id`, [org, mode, uid.o1]), 'opp'));
const mkShift = async (o, org, h) => val(await must(op(`insert into public.shifts (opportunity_id,org_id,starts_at,ends_at,capacity,waitlist_limit,created_by) values ($1,$2,now()+make_interval(hours=>$3),now()+make_interval(hours=>$3+2),5,5,$4) returning id`, [o, org, h, uid.o1]), 'shift'));
const a1 = await mkOpp(A, 'application'), a2 = await mkOpp(A, 'application'), open = await mkOpp(A, 'open'), bOpp = await mkOpp(B, 'application');
const s1 = await mkShift(a1, A, 48), s2 = await mkShift(a1, A, 60), sOpen = await mkShift(open, A, 80), sOpen2 = await mkShift(open, A, 100), sB = await mkShift(bOpp, B, 120), past = await mkShift(open, A, -5);
const apply = (who, o) => as(who, `select (public.apply_to_opportunity($1,'m') ->> 'application_id')::uuid`, [o]);
const app1 = val(await must(apply('v1', a1), 'a')), app2 = val(await must(apply('v2', a1), 'a')), appB = val(await must(apply('v1', bOpp), 'a'));
const join1 = (who, s) => as(who, 'select public.join_shift($1,gen_random_uuid())', [s]);
await must(join1('v3', sOpen), 'join');
const g = val(await must(op(`insert into public.signups (shift_id,org_id,volunteer_id,status,slot,idempotency_key) select id,org_id,$2,'confirmed',tstzrange(starts_at,ends_at),gen_random_uuid() from public.shifts where id=$1 returning id`, [past, uid.v1]), 'g'));
await must(as('o1', 'select public.record_attendance($1,true,1,null)', [g]), 'att');
const fb = val(await must(as('v1', `select public.submit_feedback((select id from public.participation_records where volunteer_id=$1),2,'honest comment')`, [uid.v1]), 'fb')) ?? val(await op('select id from public.feedback limit 1'));
const fbId = val(await op('select id from public.feedback limit 1'));
const offer = (who, app, s) => as(who, `select (public.send_offer($1,$2,null) ->> 'offer_id')::uuid`, [app, s]);
const suspend = (w, on) => must(as('admin', `select public.admin_set_suspension($1,$2,'t')`, [uid[w], on]), 'suspend');
const rows0 = val(await op(`select (select count(*) from public.signups)||':'||(select count(*) from public.applications)||':'||(select count(*) from public.participation_records)`));

const d0 = JSON.parse(await defs(db));
check('P1', 'applies', (await tx(db, W22)) === '');
const d1 = Object.fromEntries(JSON.parse(await defs(db)).map((x) => [x.n, x.h]));
check('P2', 'no existing function changes', d0.every((x) => d1[x.n] === x.h));
check('P3', 'nothing callable by visitors; internals closed', val(await op(`select count(*)::int from pg_proc where pronamespace='public'::regnamespace and proname in ('set_org_block','set_volunteer_block','submit_person_report','admin_person_reports','admin_handle_person_report','submit_appeal','decide_appeal') and not has_function_privilege('anon',oid,'execute') and has_function_privilege('authenticated',oid,'execute') and proconfig::text like '%search_path=%'`)) === 7
  && val(await op(`select count(*)::int from pg_proc where pronamespace='public'::regnamespace and proname in ('_connected_to_org','_appealable_since','tg_enforce_blocks') and (has_function_privilege('anon',oid,'execute') or has_function_privilege('authenticated',oid,'execute'))`)) === 0);
for (const t of ['org_volunteer_blocks', 'person_reports', 'appeals']) check(`P4-${t}`, 'clients cannot write; visitors cannot read', !(await anon(`select 1 from public.${t}`)).ok && !(await tryAs('admin', `delete from public.${t}`)).ok && !(await tryAs('admin', `insert into public.${t} default values`)).ok && !(await tryAs('v1', `update public.${t} set created_at=now()`)).ok);

// ---- blocking by a volunteer
const vb = (who, org, on) => as(who, 'select public.set_org_block($1,$2)', [org, on]);
ok('V1', 'a volunteer blocks an organization', await vb('v1', A, true)); check('V2', 'repeating is harmless', val(await vb('v1', A, true)).changed === false);
refused('V3', 'no new offer', await offer('o1', app1, s1), 'WK_VOLUNTEER_UNAVAILABLE'); ok('V4', 'other volunteers still get offers', await tryAs('o1', 'select public.send_offer($1,$2,null)', [app2, s1])); ok('V5', 'other organizations still can', await tryAs('o2', 'select public.send_offer($1,$2,null)', [appB, sB]));
check('V6', 'also when written directly', !(await op(`insert into public.offers (application_id,org_id,shift_id,volunteer_id,expires_at,created_by) values ($1,$2,$3,$4,now()+interval '1 day',$5)`, [app1, A, s1, uid.v1, uid.o1])).ok);
check('V7', 'the organization cannot see it', (await as('o1', 'select * from public.org_volunteer_blocks')).rows.length === 0 && (await as('c1', 'select * from public.org_volunteer_blocks')).rows.length === 0); check('V8', 'the volunteer and an administrator can', (await as('v1', 'select * from public.org_volunteer_blocks')).rows.length === 1 && (await as('admin', 'select * from public.org_volunteer_blocks')).rows.length === 1); check('V9', 'another volunteer cannot', (await as('v2', 'select * from public.org_volunteer_blocks')).rows.length === 0);
ok('V10', 'the volunteer can still apply there', await tryAs('v1', `select public.apply_to_opportunity($1,'m')`, [a2])); refused('V11', 'unknown organization', await vb('v1', uid.v1, true), 'WK_ORG_NOT_FOUND'); refused('V12', 'null refused', await vb('v1', A, null), 'WK_INVALID_INPUT');
await suspend('v2', true); ok('V13', 'also while suspended', await tryAs('v2', 'select public.set_org_block($1,true)', [A])); await suspend('v2', false);
ok('V14', 'removed again', await vb('v1', A, false)); const of1 = await offer('o1', app1, s1); ok('V15', 'offers work again', of1);

// ---- blocking by an organization
const why = 'repeated no-shows without notice';
const ob = (who, v, on = true, r = why, org = A) => as(who, 'select public.set_volunteer_block($1,$2,$3,$4)', [org, uid[v], on, r]);
refused('O1', 'a coordinator cannot', await ob('c1', 'v2'), 'WK_FORBIDDEN'); refused('O2', 'another organization cannot', await ob('o2', 'v2'), 'WK_FORBIDDEN'); refused('O3', 'a reason is needed', await ob('o1', 'v2', true, 'x'), 'WK_REASON_REQUIRED'); refused('O4', 'not a stranger', await ob('o1', 'v4'), 'WK_USER_NOT_FOUND'); refused('O5', 'not its own staff', await ob('o1', 'c1'), 'WK_USER_NOT_FOUND');
refused('O6', 'unknown and unconnected people look the same', await as('o1', 'select public.set_volunteer_block($1,gen_random_uuid(),true,$2)', [A, why]), 'WK_USER_NOT_FOUND'); await suspend('o1', true); refused('O7', 'not while suspended', await ob('o1', 'v2'), 'WK_ACCOUNT_SUSPENDED'); await suspend('o1', false);
ok('O8', 'an admin blocks an applicant', await ob('o1', 'v2')); ok('O9', 'and someone who signed up', await ob('o1', 'v3')); ok('O9b', 'and one with an open offer', await ob('o1', 'v1'));
refused('O10', 'no new application', await apply('v2', a2), 'WK_NOT_ACCEPTING'); refused('O11', 'no new sign-up', await join1('v3', sOpen2), 'WK_NOT_ACCEPTING'); ok('O12', 'elsewhere everything works', await tryAs('v2', `select public.apply_to_opportunity($1,'m')`, [bOpp]));
check('O13', 'existing applications and places stay', val(await op(`select (select count(*) from public.signups)||':'||(select count(*) from public.applications)||':'||(select count(*) from public.participation_records)`)) === rows0);
ok('O14', 'the own place can still be cancelled', await tryAs('v3', 'select public.cancel_signup((select id from public.signups where volunteer_id=$1 and shift_id=$2),null)', [uid.v3, sOpen]));
refused('O14b', 'an open offer for one shift does not open another', await join1('v1', sOpen2), 'WK_NOT_ACCEPTING');
const ofId = val(of1); ok('O15', 'an open offer can still be accepted', await as('v1', 'select public.accept_offer($1,gen_random_uuid())', [ofId])); refused('O16', 'but nothing else after that', await join1('v1', sOpen2), 'WK_NOT_ACCEPTING');
await must(as('v1', 'select public.cancel_signup((select id from public.signups where volunteer_id=$1 and shift_id=$2),null)', [uid.v1, s1]), 'cancel'); refused('O16b', 'an offer that was used does not open its shift again', await op(`insert into public.signups (shift_id,org_id,volunteer_id,status,slot,idempotency_key) select id,org_id,$2,'confirmed',tstzrange(starts_at,ends_at),gen_random_uuid() from public.shifts where id=$1`, [s1, uid.v1]), 'WK_NOT_ACCEPTING');
await must(op(`insert into public.applications (opportunity_id,org_id,volunteer_id,status) values ($1,$2,$3,'withdrawn')`, [a2, A, uid.c1]), 'c1'); refused('O16c', 'staff who once applied cannot be blocked', await ob('o1', 'c1'), 'WK_USER_NOT_FOUND');
check('O17', 'the volunteer cannot see the block or the reason', (await as('v2', 'select * from public.org_volunteer_blocks')).rows.length === 0 && val(await op(`select count(*)::int from public.notifications where title ilike '%block%' or body ilike '%no-shows%'`)) === 0);
check('O18', 'admins of that organization see it; coordinators and others do not', (await as('o1', 'select * from public.org_volunteer_blocks')).rows.length === 3 && (await as('c1', 'select * from public.org_volunteer_blocks')).rows.length === 0 && (await as('o2', 'select * from public.org_volunteer_blocks')).rows.length === 0);
check('O19', 'audited without the reason', val(await op(`select count(*)::int from public.audit_logs where entity_type='org_volunteer_blocks' and action='block' and details='{}'::jsonb`)) === 3);
ok('O20', 'lifted', await ob('o1', 'v3', false, null)); ok('O21', 'and sign-up works again', await tryAs('v3', 'select public.join_shift($1,gen_random_uuid())', [sOpen2]));

// ---- reports
const rep = (who, v, cat = 'safety', text = 'Threatened another volunteer during the shift.', org = A) => as(who, 'select public.submit_person_report($1,$2,$3,$4)', [uid[v], org, cat, text]);
const r1 = await rep('c1', 'v2'); ok('R1', 'staff report a volunteer', r1); ok('R2', 'a volunteer reports staff of the same organization', await rep('v2', 'c1', 'harassment')); refused('R3', 'not a stranger', await rep('c1', 'v4'), 'WK_USER_NOT_FOUND'); refused('R4', 'a stranger cannot report', await rep('v4', 'v2'), 'WK_USER_NOT_FOUND'); refused('R5', 'not through an organization only one belongs to', await rep('o2', 'v2', 'safety', undefined, B), 'WK_USER_NOT_FOUND'); refused('R6', 'not oneself', await rep('c1', 'c1'), 'WK_INVALID_INPUT'); refused('R7', 'a category is needed', await rep('c1', 'v1', 'gossip'), 'WK_INVALID_INPUT'); refused('R8', 'and a description', await rep('c1', 'v1', 'safety', 'short'), 'WK_INVALID_INPUT'); refused('R9', 'once while open', await rep('c1', 'v2'), 'WK_ALREADY_REPORTED');
await suspend('v3', true); refused('R10', 'not while suspended', await rep('v3', 'c1'), 'WK_ACCOUNT_SUSPENDED'); await suspend('v3', false);
for (const [w, n0] of [['v2', 1], ['o1', 0], ['v1', 0], ['o2', 0]]) check(`R11-${w}`, 'only own reports are visible', (await as(w, 'select id from public.person_reports')).rows.length === n0);
for (const col of ['admin_note', 'handled_by', 'subject_id', '*']) check(`R12-${col}`, 'private columns are closed', !(await as('c1', `select ${col} from public.person_reports`)).ok);
refused('R13', 'only administrators list reports', await as('o1', 'select * from public.admin_person_reports()'), 'WK_FORBIDDEN'); check('R14', 'they do', (await as('admin', 'select * from public.admin_person_reports()')).rows.length === 2);
const id1 = val(r1), han = (who, id, st, note) => as(who, 'select public.admin_handle_person_report($1,$2::public.complaint_status,$3)', [id, st, note]);
refused('R15', 'only administrators handle', await han('c1', id1, 'resolved', 'note long enough'), 'WK_FORBIDDEN'); refused('R16', 'a note is needed to close', await han('admin', id1, 'resolved', null), 'WK_REASON_REQUIRED'); ok('R17', 'start review', await han('admin', id1, 'in_review', null)); ok('R18', 'resolve', await han('admin', id1, 'resolved', 'Spoke with both people.')); refused('R19', 'closed is closed', await han('admin', id1, 'open', null), 'WK_INVALID_TRANSITION'); refused('R20', 'unknown report', await han('admin', uid.v1, 'resolved', 'note long enough'), 'WK_REPORT_NOT_FOUND');
check('R21', 'the reporter is told the status only; the subject nothing', val(await op(`select count(*)::int from public.notifications where user_id=$1 and title='Your report was updated' and body not like '%Spoke%'`, [uid.c1])) === 2 && val(await op(`select count(*)::int from public.notifications where user_id=$1 and title ilike '%report%'`, [uid.v2])) === 0);
ok('R22', 'after closing, a new report is possible', await rep('c1', 'v2')); for (const v of ['v1', 'v3', 'o1', 'admin2']) ok(`R23-${v}`, 'up to five open', await rep('c1', v)); await must(op(`insert into public.applications (opportunity_id,org_id,volunteer_id) values ($1,$2,$3)`, [a2, A, uid.v4]), 'v4'); refused('R24', 'not a sixth', await rep('c1', 'v4'), 'WK_TOO_MANY_COMPLAINTS');
const about = val(await op('select id from public.person_reports where subject_id=$1', [uid.admin2])); check('R25', 'an administrator never sees or handles a report about themselves', !(await as('admin2', 'select * from public.admin_person_reports()')).rows.some((x) => x.report_id === about)); refused('R26', 'nor handles it', await han('admin2', about, 'dismissed', 'note long enough'), 'WK_REPORT_NOT_FOUND'); check('R27', 'nor is told about it', val(await op(`select count(*)::int from public.notifications where user_id=$1 and title='New report about a person'`, [uid.admin2])) < val(await op(`select count(*)::int from public.notifications where user_id=$1 and title='New report about a person'`, [uid.admin])));
ok('R28', 'an administrator can report', await rep('admin2', 'v2')); refused('R29', 'but not handle the own report', await han('admin2', val(await op('select id from public.person_reports where reporter_id=$1', [uid.admin2])), 'dismissed', 'note long enough'), 'WK_CONFLICT_OF_INTEREST');

// ---- appeals
const say = 'This decision was a mistake, here is why.', ap = (who, kind, t, text = say) => as(who, 'select public.submit_appeal($1,$2,$3)', [kind, t, text]), dec = (who, id, yes, ans = 'Reviewed again by an administrator.') => as(who, 'select public.decide_appeal($1,$2,$3)', [id, yes, ans]);
refused('A1', 'nothing to appeal', await ap('v2', 'account_suspension', uid.v2), 'WK_NOTHING_TO_APPEAL'); await suspend('v2', true);
refused('A2', 'not for someone else', await ap('v1', 'account_suspension', uid.v2), 'WK_NOTHING_TO_APPEAL'); refused('A3', 'a statement is needed', await ap('v2', 'account_suspension', uid.v2, 'short'), 'WK_INVALID_INPUT'); refused('A4', 'unknown kind', await ap('v2', 'bad_mood', uid.v2), 'WK_NOTHING_TO_APPEAL'); refused('A4b', 'no kind', await ap('v2', null, uid.v2), 'WK_NOTHING_TO_APPEAL');
const p1 = await ap('v2', 'account_suspension', uid.v2); ok('A5', 'a suspended person appeals', p1); refused('A6', 'once per decision', await ap('v2', 'account_suspension', uid.v2), 'WK_ALREADY_APPEALED');
check('A7', 'private: own and administrators', (await as('v2', 'select id from public.appeals')).rows.length === 1 && (await as('admin', 'select id from public.appeals')).rows.length === 1 && (await as('o1', 'select id from public.appeals')).rows.length === 0 && !(await as('v2', 'select answered_by from public.appeals')).ok);
refused('A8', 'only administrators decide', await dec('v2', val(p1), true), 'WK_FORBIDDEN'); refused('A9', 'a reason is needed', await dec('admin', val(p1), false, 'no'), 'WK_REASON_REQUIRED'); refused('A9b', 'a decision is needed', await dec('admin', val(p1), null), 'WK_REASON_REQUIRED'); ok('A10', 'declined', await dec('admin', val(p1), false)); check('A11', 'still suspended, answered, told', val(await op('select suspended_at is not null from public.profiles where id=$1', [uid.v2])) === true && val(await op(`select count(*)::int from public.notifications where user_id=$1 and title='Your appeal was declined' and body like 'Reviewed again%'`, [uid.v2])) === 1); refused('A12', 'not decided twice', await dec('admin', val(p1), true), 'WK_INVALID_STATE'); refused('A13', 'and not appealed again', await ap('v2', 'account_suspension', uid.v2), 'WK_ALREADY_APPEALED');
await suspend('v2', false); await suspend('v2', true); const p2 = await ap('v2', 'account_suspension', uid.v2); ok('A14', 'a new suspension can be appealed', p2); ok('A15', 'accepted', await dec('admin', val(p2), true)); check('A16', 'the suspension is lifted in the same step', val(await op('select suspended_at is null from public.profiles where id=$1', [uid.v2])) === true);
await suspend('v2', true); const p3 = await ap('v2', 'account_suspension', uid.v2); await suspend('v2', false); refused('A17', 'an outdated appeal cannot be accepted', await dec('admin', val(p3), true), 'WK_APPEAL_OUTDATED'); await suspend('v2', true); refused('A18', 'nor applied to a newer decision', await dec('admin', val(p3), true), 'WK_APPEAL_OUTDATED'); ok('A19', 'it can be declined', await dec('admin', val(p3), false)); await suspend('v2', false);
refused('A20', 'a rejected organization: not by others', await ap('o2', 'organization_rejected', R), 'WK_NOTHING_TO_APPEAL'); refused('A20b', 'not under another kind', await ap('o1', 'organization_suspended', R), 'WK_NOTHING_TO_APPEAL'); const p4 = await ap('o1', 'organization_rejected', R); ok('A21', 'by its admin', p4); ok('A22', 'accepted', await dec('admin', val(p4), true)); check('A23', 'goes back to the queue, not approved', val(await op('select status::text from public.organizations where id=$1', [R])) === 'pending');
await must(as('admin', `select public.review_organization($1,'suspended','reason')`, [A]), 's'); refused('A24', 'a coordinator cannot', await ap('c1', 'organization_suspended', A), 'WK_NOTHING_TO_APPEAL'); const p5 = await ap('o1', 'organization_suspended', A); ok('A25', 'its admin can', p5); refused('A26', 'not decided by a member of it', await dec('admin2', val(p5), true), 'WK_CONFLICT_OF_INTEREST'); ok('A27', 'accepted', await dec('admin', val(p5), true)); check('A28', 'reinstated', val(await op('select status::text from public.organizations where id=$1', [A])) === 'verified');
await must(as('admin', `select public.moderate_feedback($1,'hidden','language')`, [fbId]), 'hide'); refused('A29', 'a hidden review: not by the organization', await ap('o1', 'feedback_hidden', fbId), 'WK_NOTHING_TO_APPEAL'); const p6 = await ap('v1', 'feedback_hidden', fbId); ok('A30', 'by its author', p6); refused('A31', 'not decided by staff of that organization', await dec('admin2', val(p6), true), 'WK_CONFLICT_OF_INTEREST'); ok('A32', 'accepted', await dec('admin', val(p6), true)); check('A33', 'published again', val(await op('select status::text from public.feedback where id=$1', [fbId])) === 'published');
check('A34', 'audited for administrators only', val(await op(`select count(*)::int from public.audit_logs where entity_type='appeals' and org_id is null`)) === 6); refused('A35', 'unknown appeal', await dec('admin', uid.v1, true), 'WK_APPEAL_NOT_FOUND'); check('A36', 'one appeal, one reward: nothing else was undone', val(await op('select count(*)::int from public.profiles where suspended_at is not null')) === 0, fb);

// ---- rollback and other proposals
check('B0', 'rollback refuses while reports or appeals exist', (await tx(db, RB22)).includes('WK22_ROLLBACK_BLOCKED'));
const { db: d2 } = await freshDb(join(root, 'migrations')); const base = [await defs(d2), await rel(d2)];
check('B1', 'apply, roll back: exactly as before', (await tx(d2, W22)) === '' && (await tx(d2, RB22)) === '' && (await defs(d2)) === base[0] && (await rel(d2)) === base[1]);
check('B2', 'with wk18, wk17, wk20 and wk21, before and after', (await tx(d2, W22)) === '' && (await tx(d2, prop('wk18_suspended_person_access.sql'))) === '' && (await tx(d2, prop('wk17_suspension_access.sql'))) === '' && (await tx(d2, prop('wk20_team_roles.sql'))) === '' && (await tx(d2, prop('wk21_trust.sql'))) === '' && (await tx(d2, RB22)) === '' && (await tx(d2, W22)) === '');
check('B3', 'blocking still works after wk17 and wk18 in the first database', (await tx(db, prop('wk18_suspended_person_access.sql'))) === '' && (await tx(db, prop('wk17_suspension_access.sql'))) === '' && (await vb('v2', A, true)).ok && (await offer('o1', app2, s2)).msg?.includes('WK_VOLUNTEER_UNAVAILABLE'));

const pass = results.filter((r) => r.pass).length;
for (const r of results) if (!r.pass) console.log(`FAIL ${r.id} ${r.desc}${r.detail ? ' :: ' + r.detail : ''}`);
console.log(`\n${pass}/${results.length} passed`);
process.exit(pass === results.length ? 0 : 1);
