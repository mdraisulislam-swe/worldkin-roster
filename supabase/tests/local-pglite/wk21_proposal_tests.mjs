// Local-only checks for supabase/proposals/wk21_trust.sql (NOT applied to any live database).
// Usage: node wk21_proposal_tests.mjs <repo>/supabase
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { freshDb } from './apply.mjs';

const root = process.argv[2], prop = (f) => readFileSync(join(root, 'proposals', f), 'utf8');
const W21 = prop('wk21_trust.sql'), RB21 = prop('wk21_trust_rollback.sql');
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
const rel = async (d) => JSON.stringify((await d.query(`select policyname||coalesce(qual,'')||coalesce(with_check,'') x from pg_policies union all select relname||relkind::text||coalesce(relacl::text,'') from pg_class where relnamespace='public'::regnamespace
  union all select table_name||'.'||column_name||data_type from information_schema.columns where table_schema='public' union all select tgname::text from pg_trigger where not tgisinternal union all select conname::text from pg_constraint where connamespace='public'::regnamespace order by 1`)).rows);

for (const u of ['admin', 'admin2', 'o1', 'o2', 'c1', 'v1', 'v2', 't1']) uid[u] = val(await must(op(`insert into auth.users (email, raw_user_meta_data, email_confirmed_at) values ($1,$2,now()) returning id`, [`${u}@wk.test`, { full_name: u.toUpperCase() }]), u));
await must(op(`update public.profiles set platform_role='platform_admin' where id in ($1,$2)`, [uid.admin, uid.admin2]), 'admin');
const mkOrg = async (who, slug, name) => val(await must(as(who, `select public.create_organization($2,$1,'health','BD','d',null)`, [slug, name]), slug));
const R = await mkOrg('o1', 'real', 'Real Help'), D = await mkOrg('o2', 'sample', 'Sample Group'), N = await mkOrg('o1', 'new-org', 'New Org');
for (const o of [R, D]) await must(as('admin', `select public.review_organization($1,'verified',null)`, [o]), 'verify');
await must(op(`insert into public.org_members (org_id,user_id,role) values ($1,$2,'coordinator'),($3,$4,'coordinator')`, [R, uid.c1, R, uid.admin2]), 'members');
const past = async (org, vols) => {
  const o = val(await must(op(`insert into public.opportunities (country_code,city,org_id,title,description,cause,status,created_by) values ($3,$4,$1,'Role','A description long enough for the check.','health','published',$2) returning id`, [org, uid.o1, org === D ? 'NP' : 'BD', org === D ? 'Kathmandu' : 'Dhaka']), 'opp'));
  const s = val(await must(op(`insert into public.shifts (opportunity_id,org_id,starts_at,ends_at,capacity,created_by) values ($1,$2,now()-interval '5 hours',now()-interval '2 hours',9,$3) returning id`, [o, org, uid.o1]), 'shift'));
  for (const v of vols) { const g = val(await must(op(`insert into public.signups (shift_id,org_id,volunteer_id,status,slot,idempotency_key) select id,org_id,$2,'confirmed',tstzrange(starts_at,ends_at),gen_random_uuid() from public.shifts where id=$1 returning id`, [s, uid[v]]), 'signup')); await must(as(org === D ? 'o2' : 'o1', 'select public.record_attendance($1,true,2,null)', [g]), 'attend'); }
};
await past(R, ['v1', 't1']); await past(D, ['v2']);
const stats = (f, who) => (who ? as(who, `select public.${f}()`) : anon(`select public.${f}()`)).then(val);
const g = await stats('platform_stats'); check('G1', 'today: demo content is counted', Number(g.verified_hours) === 6 && Number(g.completed_events) === 2 && Number(g.verified_organizations) === 2, g);
ok('G2', 'today: an approved organization can rename itself', await tryAs('o1', `update public.organizations set name='Famous Charity' where id=$1`, [R]));
ok('G3', 'today: approval needs no evidence', await tryAs('admin', `select public.review_organization($1,'verified',null)`, [N]));

const before = val(await op(`select md5(string_agg(o.name||o.status::text||o.slug,'|' order by o.id)) from public.organizations o`));
check('P1', 'applies', (await tx(db, W21)) === '');
check('P2', 'nothing is marked and no organization changes', val(await op(`select count(*)::int from public.organizations where is_demo`)) === 0 && val(await op('select count(*)::int from public.profiles where is_demo')) === 0 && val(await op(`select md5(string_agg(o.name||o.status::text||o.slug,'|' order by o.id)) from public.organizations o`)) === before);
check('P3', 'with nothing marked, the new counts equal the old', JSON.stringify(await stats('public_stats')) === JSON.stringify(await stats('platform_stats')), [await stats('public_stats'), await stats('platform_stats')]);
check('P4', 'grants: statistics public, administration signed-in, internals closed', val(await op(`select string_agg(proname||':'||has_function_privilege('anon',oid,'execute')||has_function_privilege('authenticated',oid,'execute'), ',' order by proname) from pg_proc where pronamespace='public'::regnamespace and proname in ('public_stats','admin_rename_organization','admin_set_org_demo','admin_record_org_check','admin_revoke_org_check','_admin_org_begin','_has_current_check','tg_org_name_lock','tg_org_checks_guard')`))
  === '_admin_org_begin:falsefalse,_has_current_check:falsefalse,admin_record_org_check:falsetrue,admin_rename_organization:falsetrue,admin_revoke_org_check:falsetrue,admin_set_org_demo:falsetrue,public_stats:truetrue,tg_org_checks_guard:falsefalse,tg_org_name_lock:falsefalse');

// ---- demo marker
const why = 'owner decision, sample data';
const demo = (who, org, on, reason = why) => as(who, 'select public.admin_set_org_demo($1,$2,$3)', [org, on, reason]);
for (const who of ['o2', 'c1', 'v1']) refused(`D1-${who}`, 'only platform administrators', await demo(who, D, true), 'WK_FORBIDDEN');
check('D2', 'signed-out visitors cannot', !(await anon('select public.admin_set_org_demo($1,true,$2)', [D, why])).ok);
refused('D3', 'a reason is needed', await demo('admin', D, true, 'short'), 'WK_REASON_REQUIRED');
refused('D4', 'not for one’s own organization', await demo('admin2', R, true), 'WK_CONFLICT_OF_INTEREST');
refused('D5', 'unknown organization', await demo('admin', '00000000-0000-4000-8000-000000000000', true), 'WK_ORG_NOT_FOUND');
refused('D6', 'null is refused', await demo('admin', D, null), 'WK_INVALID_INPUT');
const d7 = await demo('admin', D, true); check('D7', 'marking adds the label to the name', d7.ok && val(await op('select name from public.organizations where id=$1', [D])) === 'Sample Group (Demo)', d7);
check('D8', 'repeating changes nothing', val(await demo('admin', D, true)).changed === false);
check('D9', 'an organization admin cannot clear or set it', !(await tryAs('o2', 'update public.organizations set is_demo=false where id=$1', [D])).ok && !(await tryAs('o1', 'update public.organizations set is_demo=true where id=$1', [R])).ok);
check('D10', 'nor a person their own account', !(await tryAs('v1', 'update public.profiles set is_demo=true where id=$1', [uid.v1])).ok);
check('D11', 'a demo organization keeps its label', !(await op(`update public.organizations set name='Real Sounding' where id=$1`, [D])).ok);
refused('D12', 'also for administrators', await as('admin', 'select public.admin_rename_organization($1,$2,$3)', [D, 'Real Sounding', why]), 'WK_DEMO_NAME');
check('D13', 'visitors can see the marker', val(await anon('select is_demo from public.organizations where id=$1', [D])) === true);
check('D14', 'a 120-character name still fits', (await op(`update public.organizations set name=repeat('x',120) where id=$1`, [N])).ok && (await demo('admin', N, true)).ok && val(await op('select char_length(name) from public.organizations where id=$1', [N])) <= 120 && (await demo('admin', N, false)).ok);
check('D15', 'the reason is audited and not shown to the organization', val(await op(`select count(*)::int from public.audit_logs where action='mark_demo' and entity_id=$1 and details->>'reason'=$2 and org_id is null`, [D, why])) === 1 && val(await as('o2', `select count(*)::int from public.audit_logs where details::text like '%owner decision%'`)) === 0);
check('D16', 'its admins are told, without the reason', val(await op(`select count(*)::int from public.notifications where user_id=$1 and title='Marked as a demo organization' and body is null`, [uid.o2])) === 1);

// ---- statistics
let s = await stats('public_stats'); check('S1', 'demo organization leaves every count', Number(s.verified_organizations) === 1 && Number(s.active_opportunities) === 1 && Number(s.completed_events) === 1 && Number(s.verified_hours) === 4 && Number(s.countries) === 1 && Number(s.cities) === 1, s);
const vols = Number(s.volunteers);
await op('update public.profiles set is_demo=true where id=$1', [uid.t1]);
s = await stats('public_stats'); check('S2', 'a demo account leaves the people and its hours', Number(s.volunteers) === vols - 1 && Number(s.verified_hours) === 2, s);
check('S3', 'the same for visitors and members', JSON.stringify(await stats('public_stats', 'v1')) === JSON.stringify(s));
await must(as('admin', `select public.admin_set_suspension($1,true,'x')`, [uid.v2]), 'suspend'); check('S4', 'suspended people are not counted', Number((await stats('public_stats')).volunteers) === vols - 2); await must(as('admin', `select public.admin_set_suspension($1,false,'x')`, [uid.v2]), 'unsuspend');
check('S5', 'the function shows counts only', Object.keys(s).sort().join() === 'active_opportunities,cities,completed_events,countries,verified_hours,verified_organizations,volunteers');

// ---- name lock
refused('L1', 'an approved organization cannot rename itself', await as('o1', `update public.organizations set name='Famous Charity' where id=$1`, [R]), 'WK_ORG_NAME_LOCKED');
ok('L2', 'before the first review it can', await as('o1', `update public.organizations set name='New Org' where id=$1`, [N]));
check('L3', 'other fields still can', (await as('o1', `update public.organizations set description='Better text', city='Dhaka' where id=$1`, [R])).affected === 1);
ok('L4', 'sending the same name is no change', await as('o1', `update public.organizations set name='Real Help', description='Text' where id=$1`, [R]));
await must(as('admin', `select public.review_organization($1,'suspended','reason')`, [R]), 'suspend org'); refused('L5', 'a suspended one cannot', await as('o1', `update public.organizations set name='Other' where id=$1`, [R]), 'WK_ORG_NAME_LOCKED'); ok('L6', 'reinstating needs no new evidence', await as('admin', `select public.review_organization($1,'verified',null)`, [R]));
const ren = (who, org, name, r = why) => as(who, 'select public.admin_rename_organization($1,$2,$3)', [org, name, r]);
for (const who of ['o1', 'v1']) refused(`L7-${who}`, 'only platform administrators rename', await ren(who, R, 'Other Name'), 'WK_FORBIDDEN');
refused('L8', 'not their own organization', await ren('admin2', R, 'Other Name'), 'WK_CONFLICT_OF_INTEREST'); refused('L9', 'a name is needed', await ren('admin', R, ' '), 'WK_INVALID_INPUT'); refused('L10', 'a reason is needed', await ren('admin', R, 'Other Name', ''), 'WK_REASON_REQUIRED');
check('L11', 'an administrator can, with a reason; audited and told', (await ren('admin', R, ' Real Help BD ')).ok && val(await op('select name from public.organizations where id=$1', [R])) === 'Real Help BD' && val(await op(`select details->>'from' from public.audit_logs where action='rename' and entity_id=$1`, [R])) === 'Real Help' && val(await op(`select count(*)::int from public.notifications where user_id=$1 and title='Organization name changed'`, [uid.o1])) === 1);

// ---- evidence
const rec = (who, org, kind, ev = 'Letter from the group, seen in the private documents', exp = null) => as(who, 'select public.admin_record_org_check($1,$2,$3,$4)', [org, kind, ev, exp]);
const approve = () => tryAs('admin', `select public.review_organization($1,'verified',null)`, [N]);
refused('E1', 'a first approval without evidence is refused', await approve(), 'WK_EVIDENCE_MISSING');
for (const who of ['o1', 'c1', 'v1']) refused(`E2-${who}`, 'only platform administrators record checks', await rec(who, N, 'group_confirmed'), 'WK_FORBIDDEN');
refused('E3', 'evidence text is needed', await rec('admin', N, 'group_confirmed', 'too short'), 'WK_EVIDENCE_REQUIRED'); refused('E4', 'unknown kind', await rec('admin', N, 'nice_people'), 'WK_INVALID_INPUT'); refused('E5', 'no kind', await rec('admin', N, null), 'WK_INVALID_INPUT');
refused('E6', 'not for one’s own organization', await rec('admin2', R, 'group_confirmed'), 'WK_CONFLICT_OF_INTEREST'); refused('E7', 'an expiry in the past', await rec('admin', N, 'group_confirmed', undefined, '2020-01-01'), 'WK_INVALID_INPUT'); refused('E8', 'a demo organization gets no check', await rec('admin', D, 'group_confirmed'), 'WK_DEMO_ORG');
ok('E9', 'another kind can be recorded', await rec('admin', N, 'registration_reviewed')); refused('E10', 'but does not replace the required one', await approve(), 'WK_EVIDENCE_MISSING');
ok('E10b', 'the other organization’s check does not count', await rec('admin', R, 'group_confirmed')); refused('E10c', 'still refused', await approve(), 'WK_EVIDENCE_MISSING');
const c1 = val(await rec('admin', N, 'group_confirmed', undefined, '2999-01-01')); ok('E11', 'with it, approval works', await approve());
const rev = (who, id, r = 'the letter was not genuine') => as(who, 'select public.admin_revoke_org_check($1,$2)', [id, r]);
refused('E12', 'organizations cannot revoke', await rev('o1', c1), 'WK_FORBIDDEN'); refused('E13', 'revoking needs a reason', await rev('admin', c1, 'x'), 'WK_REASON_REQUIRED'); refused('E14', 'unknown check', await rev('admin', uid.v1), 'WK_CHECK_NOT_FOUND');
ok('E15', 'revoked', await rev('admin', c1)); refused('E16', 'only once', await rev('admin', c1), 'WK_INVALID_STATE'); refused('E17', 'and approval is refused again', await approve(), 'WK_EVIDENCE_MISSING');
for (const [id, q] of [['E18', `update public.organization_checks set evidence='something else entirely'`], ['E19', 'delete from public.organization_checks'], ['E20', 'truncate public.organization_checks'], ['E21', `update public.organization_checks set revoked_at=null, revoked_by=null, revoke_reason=null`]]) check(id, 'checks cannot be edited, deleted or un-revoked, even by the operator', !(await op(q)).ok);
check('E22', 'a revoke cannot smuggle in another change', !(await op(`update public.organization_checks set revoked_at=now(), revoked_by='${uid.admin}', revoke_reason='a long enough reason', evidence='changed evidence' where revoked_at is null`)).ok);
for (const who of ['o1', 'c1', 'v1']) check(`E23-${who}`, 'evidence is hidden from everyone else', (await as(who, 'select * from public.organization_checks')).rows.length === 0); check('E24', 'and not readable by visitors', !(await anon('select * from public.organization_checks')).ok);
check('E25', 'clients cannot write it directly', !(await tryAs('admin', `insert into public.organization_checks (org_id,kind,evidence,reviewed_by) values ($1,'group_confirmed','long enough evidence',$2)`, [N, uid.admin])).ok);
check('E26', 'the audit log has the fact, not the evidence, and not for the organization', val(await op(`select count(*)::int from public.audit_logs where entity_type='organization_checks' and org_id is null`)) === 4 && val(await op(`select count(*)::int from public.audit_logs where details::text like '%Letter from the group%'`)) === 0);
await op(`alter table public.organization_checks disable trigger organization_checks_guard`); await op(`insert into public.organization_checks (org_id,kind,evidence,reviewed_by,expires_on) values ($1,'group_confirmed','long enough evidence',$2,current_date - 1)`, [N, uid.admin]); await op(`alter table public.organization_checks enable trigger organization_checks_guard`); refused('E27', 'an expired check does not count', await approve(), 'WK_EVIDENCE_MISSING');
ok('E28', 'rejecting needs no evidence', await tryAs('admin', `select public.review_organization($1,'rejected','reason')`, [N])); await demo('admin', N, true); ok('E29', 'a demo organization can be approved, with its label', await approve());

// ---- rollback and other proposals
check('B0', 'rollback refuses while evidence exists', (await tx(db, RB21)).includes('WK21_ROLLBACK_BLOCKED'));
const { db: d2 } = await freshDb(join(root, 'migrations')); const base = [await defs(d2), await rel(d2)];
check('B1', 'apply, roll back: exactly as before', (await tx(d2, W21)) === '' && (await tx(d2, RB21)) === '' && (await defs(d2)) === base[0] && (await rel(d2)) === base[1]);
check('B2', 'with wk18, wk17 and wk20 after it, and before it', (await tx(d2, W21)) === '' && (await tx(d2, prop('wk18_suspended_person_access.sql'))) === '' && (await tx(d2, prop('wk17_suspension_access.sql'))) === '' && (await tx(d2, prop('wk20_team_roles.sql'))) === '' && (await tx(d2, RB21)) === '' && (await tx(d2, W21)) === '');
check('B3', 'public statistics still work after wk17 (corrected hours)', JSON.stringify((await d2.query('select public.public_stats() s')).rows[0].s).includes('verified_hours'));
check('W1', 'after wk17 in the first database, demo data stays out and corrections count', (await tx(db, prop('wk18_suspended_person_access.sql'))) === '' && (await tx(db, prop('wk17_suspension_access.sql'))) === '' && Number((await stats('public_stats')).verified_hours) === 2 && Number((await stats('platform_stats')).verified_hours) === 6);
const sg = val(await op(`select id from public.participation_records where volunteer_id=$1`, [uid.v1])); const cor = await as('admin', `select public.admin_correct_attendance($1,2,1,'reason long enough','evidence long enough')`, [sg]); check('W2', 'a corrected record changes the public hours', cor.ok && Number((await stats('public_stats')).verified_hours) === 1, cor);

const pass = results.filter((r) => r.pass).length;
for (const r of results) if (!r.pass) console.log(`FAIL ${r.id} ${r.desc}${r.detail ? ' :: ' + r.detail : ''}`);
console.log(`\n${pass}/${results.length} passed`);
process.exit(pass === results.length ? 0 : 1);
