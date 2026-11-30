// Local-only checks for supabase/proposals/wk31_review_version.sql (NOT applied to any live database).
// Usage: node wk31_proposal_tests.mjs <repo>/supabase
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
const snap = async () => JSON.stringify((await db.query(`select oid::regprocedure::text x, md5(pg_get_functiondef(oid))||coalesce((select string_agg(a::text, ',' order by a::text) from unnest(proacl) a),'') y from pg_proc where pronamespace='public'::regnamespace and prokind='f' order by 1`)).rows);

for (const u of ['admin', 'adm2', 'o', 'v']) uid[u] = val(await must(op(`insert into auth.users (email, raw_user_meta_data, email_confirmed_at) values ($1,$2,now()) returning id`, [`${u}@wk.test`, { full_name: u }]), u));
for (const u of ['admin', 'adm2']) await must(op(`update public.profiles set platform_role='platform_admin' where id=$1`, [uid[u]]), u);
let n = 0;
const org = async () => { const s = `org-${++n}`; return val(await must(as('o', `select public.create_organization($1,$1,'health','BD','d',null)`, [s]), 'org')); };
/** What the screen gets: text with microseconds, exactly as the data API sends it. */
const see = async (id) => (await must(as('admin', `select o.updated_at::text as a, (select d.updated_at::text from public.organization_private d where d.org_id=o.id) as b from public.organizations o where o.id=$1`, [id]), 'see')).rows[0];
const decide = (id, s, d = 'verified', why = null, u = 'admin') => as(u, 'select public.review_organization_seen($1,$2::public.org_status,$3,$4::timestamptz,$5::timestamptz)', [id, d, why, s.a, s.b]);
const status = async (id) => val(await op('select status::text from public.organizations where id=$1', [id]));
const edit = (id, set) => must(as('o', `update public.organizations set ${set} where id=$1`, [id]), 'edit'), editP = (id, set) => must(as('o', `update public.organization_private set ${set} where org_id=$1`, [id]), 'editP');

const old = await org(); await must(as('admin', `select public.review_organization($1,'verified',null)`, [old]), 'old'); const oldRow = JSON.stringify((await db.query('select * from public.organizations where id=$1', [old])).rows), base = await snap();
check('P1', 'applies, rolls back exactly, applies again', (await tx(prop('wk31_review_version.sql'))) === '' && (await tx(prop('wk31_review_version_rollback.sql'))) === '' && (await snap()) === base && (await tx(prop('wk31_review_version.sql'))) === '');
check('P2', 'earlier decisions are unchanged', JSON.stringify((await db.query('select * from public.organizations where id=$1', [old])).rows) === oldRow);
check('P3', 'the existing function is not redefined', (await snap()).includes(JSON.parse(base).find((r) => r.x.startsWith('review_organization(')).y.slice(0, 32)));
check('P4', 'rights: signed-in people call the new one, visitors neither, the app no longer the old one', val(await op(`select has_function_privilege('authenticated','public.review_organization_seen(uuid,public.org_status,text,timestamptz,timestamptz)','execute') and not has_function_privilege('anon','public.review_organization_seen(uuid,public.org_status,text,timestamptz,timestamptz)','execute') and not has_function_privilege('authenticated','public.review_organization(uuid,public.org_status,text)','execute') and not has_function_privilege('anon','public.review_organization(uuid,public.org_status,text)','execute')`)) === true);

const a = await org(); allowed('V1', 'nothing changed: approved', await decide(a, await see(a))); check('V2', 'verified, by this administrator, in the audit log', (await status(a)) === 'verified' && val(await op('select reviewed_by from public.organizations where id=$1', [a])) === uid.admin && val(await op(`select count(*)::int from public.audit_logs where entity_type='organizations' and entity_id=$1 and actor_id=$2 and action='update'`, [a, uid.admin])) === 1);
for (const [id, what, f] of [['C1', 'name', (o) => edit(o, `name='Other Name'`)], ['C2', 'website', (o) => edit(o, `website='https://other.example'`)], ['C3', 'logo', (o) => edit(o, `logo_url=null, description='x'`)], ['C4', 'registration number', (o) => editP(o, `registration_id='FAKE-1'`)], ['C5', 'documents', (o) => editP(o, `verification_docs=array['${o}/new.pdf']`)], ['C6', 'changed and changed back', async (o) => { await edit(o, `name='Other Name'`); await edit(o, `name='org-x'`); }]]) {
  const o = await org(), s = await see(o); await f(o); refused(id, `${what} changed after it was read: refused`, await decide(o, s), 'WK_REVIEW_CHANGED'); check(`${id}-state`, 'and it stays waiting', (await status(o)) === 'pending'); allowed(`${id}-again`, 'after looking again: approved', await decide(o, await see(o)));
}
{ const o = await org(); await must(op('delete from public.organization_private where org_id=$1', [o]), 'd'); const s = await see(o); check('N1', 'no private details: an empty version', s.b === null); await must(as('o', `insert into public.organization_private (org_id, registration_id) values ($1,'NEW')`, [o]), 'i'); refused('N2', 'details added after reading: refused', await decide(o, s), 'WK_REVIEW_CHANGED'); allowed('N3', 'after looking again', await decide(o, await see(o))); }
{ const o = await org(), s = await see(o); refused('N4', 'no version sent: refused', await decide(o, { a: null, b: null }), 'WK_REVIEW_CHANGED'); refused('N5', 'private version missing: refused', await decide(o, { a: s.a, b: null }), 'WK_REVIEW_CHANGED'); refused('N6', 'an invented version: refused', await decide(o, { a: '2030-01-01', b: s.b }), 'WK_REVIEW_CHANGED'); }
// ---- an organization cannot avoid a refusal or a suspension by editing
{ const o = await org(), s = await see(o); await edit(o, `name='Changed'`); allowed('S1', 'reject works on an old version', await decide(o, s, 'rejected', 'A reason.')); const p = await org(); await must(decide(p, await see(p)), 'v'); const t = await see(p); await edit(p, `description='Changed'`); allowed('S2', 'suspend works on an old version', await decide(p, t, 'suspended', 'A reason.')); await edit(p, `description='Changed again'`).catch(() => 0); refused('S3', 'reinstate does not', await decide(p, t), 'WK_REVIEW_CHANGED'); allowed('S4', 'reinstate after looking again', await decide(p, await see(p))); }
// ---- every existing rule still decides
{ const o = await org(), s = await see(o); for (const u of ['o', 'v']) refused(`E1-${u}`, 'only administrators', await decide(o, s, 'verified', null, u), 'WK_FORBIDDEN'); refused('E2', 'a reason is needed to reject', await decide(o, s, 'rejected', ' '), 'WK_REASON_REQUIRED'); refused('E3', 'not a state that does not exist', await decide(o, s, 'suspended', 'A reason.'), 'WK_INVALID_TRANSITION'); await must(op(`insert into public.org_members (org_id,user_id,role) values ($1,$2,'coordinator')`, [o, uid.adm2]), 'm'); refused('E4', 'not the own organization', await decide(o, s, 'verified', null, 'adm2'), 'WK_CONFLICT_OF_INTEREST'); refused('E5', 'unknown organization', await decide('00000000-0000-4000-8000-000000000000', s), 'WK_ORG_NOT_FOUND'); refused('E6', 'the old function is closed for the app', await as('admin', `select public.review_organization($1,'verified',null)`, [o]), 'permission denied'); refused('E7', 'visitors', await run('anon', null, 'select public.review_organization_seen($1,$2,$3,$4,$5)', [o, 'verified', null, s.a, s.b]), 'permission denied'); allowed('E8', 'another administrator with the same version can', await decide(o, s)); }
// ---- with wk21
let e = ''; for (const f of ['wk18_suspended_person_access', 'wk17_suspension_access', 'wk20_team_roles', 'wk21_trust', 'wk22_safety', 'wk23_private_reviews', 'wk24_records', 'wk25_profile_details', 'wk26_donor_requests', 'wk27_comms', 'wk28_staff_hours', 'wk29_correction_limit', 'wk30_moderation_conflict']) e += await tx(prop(`${f}.sql`)); check('T1', 'the other proposals apply after it', e === '', e);
check('T2', 'the old function stays closed after wk21', val(await op(`select has_function_privilege('authenticated','public.review_organization(uuid,public.org_status,text)','execute')`)) === false);
{ const o = await org(), s = await see(o); refused('T3', 'the rules of wk21 still decide', await decide(o, s), 'WK_EVIDENCE_MISSING'); const r = await as('admin', `select public.admin_record_org_check($1,'group_confirmed','Called the number in the register.',null)`, [o]); check('T4', 'evidence recorded', r.ok, r); const t = await see(o); await edit(o, `website='https://other.example'`); refused('T5', 'changed after the evidence: refused', await decide(o, t), 'WK_REVIEW_CHANGED'); allowed('T6', 'after looking again', await decide(o, await see(o))); }
check('T7', 'rollback with them present gives the old function back', (await tx(prop('wk31_review_version_rollback.sql'))) === '' && val(await op(`select has_function_privilege('authenticated','public.review_organization(uuid,public.org_status,text)','execute') and not has_function_privilege('anon','public.review_organization(uuid,public.org_status,text)','execute')`)) === true);

const pass = results.filter((r) => r.pass).length;
for (const r of results) if (!r.pass) console.log(`FAIL ${r.id} ${r.desc}${r.detail ? ' :: ' + r.detail : ''}`);
console.log(`\n${pass}/${results.length} passed`);
process.exit(pass === results.length ? 0 : 1);
