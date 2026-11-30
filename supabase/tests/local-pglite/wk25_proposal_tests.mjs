// Local-only checks for supabase/proposals/wk25_profile_details.sql (NOT applied to any live database).
// Usage: node wk25_proposal_tests.mjs <repo>/supabase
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
const snap = async () => JSON.stringify((await db.query(`select oid::regprocedure::text x, md5(pg_get_functiondef(oid))||coalesce(proacl::text,'') y from pg_proc where pronamespace='public'::regnamespace union all select policyname, qual from pg_policies union all select relname, relkind::text||coalesce(relacl::text,'') from pg_class where relnamespace='public'::regnamespace union all select tgname::text,'' from pg_trigger where not tgisinternal order by 1,2`)).rows);

for (const u of ['admin', 'o1', 'c1', 'o2', 'v1', 'v2']) uid[u] = val(await must(op(`insert into auth.users (email, raw_user_meta_data, email_confirmed_at) values ($1,$2,now()) returning id`, [`${u}@wk.test`, { full_name: u }]), u));
await must(op(`update public.profiles set platform_role='platform_admin' where id=$1`, [uid.admin]), 'admin'); await must(op(`update public.profiles set country_code='BD'`), 'bd');
const mkOrg = async (who, slug) => { const o = val(await must(as(who, `select public.create_organization($1,$1,'health','BD','d',null)`, [slug]), slug)); await must(as('admin', `select public.review_organization($1,'verified',null)`, [o]), 'v'); return o; };
const A = await mkOrg('o1', 'org-a'); await mkOrg('o2', 'org-b');
await must(op(`insert into public.org_members (org_id,user_id,role) values ($1,$2,'coordinator')`, [A, uid.c1]), 'c1');
const opp = val(await must(op(`insert into public.opportunities (country_code,city,org_id,title,description,cause,status,selection_mode,created_by) values ('BD','Dhaka',$1,'Role','A description long enough for the check.','health','published','application',$2) returning id`, [A, uid.o1]), 'o'));
const app = val(await must(as('v1', `select (public.apply_to_opportunity($1,'m') ->> 'application_id')::uuid`, [opp]), 'a'));
const base = await snap(), sql = prop('wk25_profile_details.sql'), rb = prop('wk25_profile_details_rollback.sql');
check('P1', 'applies, rolls back exactly, applies again', (await tx(sql)) === '' && (await tx(rb)) === '' && (await snap()) === base && (await tx(sql)) === '');
// ---- own details
const set = (who, o) => { const k = Object.keys(o); return as(who, `insert into public.volunteer_details (${['user_id', ...k].join()}) values (auth.uid(),${k.map((_, i) => `$${i + 1}`).join()}) on conflict (user_id) do update set ${k.map((x) => `${x}=excluded.${x}`).join()}`, Object.values(o)); };
check('D1', 'nothing exists by default, and it is not needed to volunteer', val(await op('select count(*)::int from public.volunteer_details')) === 0 && val(await op('select count(*)::int from public.donor_availability')) === 0);
check('D2', 'a person saves and updates their details', (await set('v1', { region: 'BD-C', district: 'BD-13', area: 'Secret road area', employment_status: 'student', institution: 'College', study_level: 'Semester 3', blood_group: 'O+' })).ok && (await set('v1', { job_title: 'Tutor' })).ok);
for (const g of ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O-', 'unknown', null, 'O+']) check(`D3-${g}`, 'every choice is accepted', (await set('v1', { blood_group: g })).ok);
for (const [k, v] of [['blood_group', 'C+'], ['blood_group', 'o+'], ['employment_status', 'retired'], ['show_blood_group', 'public'], ['show_background', 'everyone'], ['region', '   '], ['institution', 'x'.repeat(161)]]) check(`D4-${k}-${v.slice(0, 6)}`, 'invalid values are refused', !(await set('v2', { [k]: v })).ok);
check('D5', 'a district needs a region', !(await set('v2', { district: 'BD-13' })).ok);
check('D6', 'both switches start private', val(await op('select show_background||show_blood_group from public.volunteer_details where user_id=$1', [uid.v1])) === 'privateprivate');
for (const w of ['v2', 'o1', 'c1', 'o2', 'admin']) check(`D7-${w}`, 'nobody else reads or changes them, administrators included', (await as(w, 'select * from public.volunteer_details')).rows.length === 0 && (await as(w, `update public.volunteer_details set blood_group='A+' where user_id=$1`, [uid.v1])).affected === 0 && (await as(w, 'delete from public.volunteer_details')).ok === false);
check('D8', 'nobody writes for someone else; visitors have no access', !(await as('v2', `insert into public.volunteer_details (user_id,blood_group) values ($1,'A+')`, [uid.o2])).ok && !(await as('v1', 'update public.volunteer_details set user_id=$1', [uid.v2])).ok && !(await anon('select 1 from public.volunteer_details')).ok);
// ---- what an organization sees
const bg = async (who) => val(await as(who, 'select public.applicant_background($1)', [app]));
check('O1', 'private: nothing', JSON.stringify(await bg('o1')) === '{}');
await set('v1', { show_background: 'organizations' }); let b = await bg('c1'); check('O2', 'background only when chosen, never location or blood group', b.institution === 'College' && b.job_title === 'Tutor' && !('blood_group' in b) && !/Secret|BD-/.test(JSON.stringify(b)), b);
await set('v1', { show_background: 'private', show_blood_group: 'organizations' }); check('O3', 'blood group only when chosen', JSON.stringify(await bg('o1')) === '{"blood_group":"O+"}'); await set('v1', { blood_group: 'unknown' }); check('O4', 'unknown shows nothing', JSON.stringify(await bg('o1')) === '{}'); await set('v1', { blood_group: 'O+', show_background: 'organizations' });
for (const w of ['o2', 'v1', 'v2', 'admin']) check(`O5-${w}`, 'only that organization', (await bg(w)) === undefined || (await bg(w)) === null); check('O6', 'not visitors', !(await anon('select public.applicant_background($1)', [app])).ok);
await must(as('admin', `select public.review_organization($1,'suspended','r')`, [A]), 's'); check('O7', 'not a suspended organization', ((await bg('o1')) ?? null) === null); await must(as('admin', `select public.review_organization($1,'verified',null)`, [A]), 'v');
await must(as('v1', 'select public.withdraw_application($1)', [app]), 'w'); check('O8', 'not after the application ended', ((await bg('o1')) ?? null) === null);
// ---- donor choice
const don = (who, on, adult = true) => as(who, 'select public.set_donor_available($1,$2)', [on, adult]), state = async (w = 'v1') => val(await op('select available from public.donor_availability where user_id=$1', [uid[w]]));
check('A1', 'a blood group does not make a donor', (await state()) === undefined);
refused('A2', 'needs details first', await don('v2', true), 'WK_DONOR_INCOMPLETE'); await set('v2', { region: 'BD-C', blood_group: 'unknown' }); refused('A3', 'unknown is not enough', await don('v2', true), 'WK_DONOR_INCOMPLETE'); await set('v2', { region: null, blood_group: 'A+' }); refused('A4', 'a place is needed', await don('v2', true), 'WK_DONOR_INCOMPLETE'); await set('v2', { region: 'BD-C' }); refused('A4b', 'a district too', await don('v2', true), 'WK_DONOR_INCOMPLETE'); for (const a of [false, null]) refused(`A4c-${a}`, 'and the 18+ statement', await don('v1', true, a), 'WK_DONOR_ADULT'); refused('A5', 'a choice is needed', await don('v1', null), 'WK_INVALID_INPUT'); check('A6', 'not by visitors', !(await anon('select public.set_donor_available(true)')).ok);
check('A7', 'on, with the time of agreement; off again', (await don('v1', true)).ok && (await state()) === true && val(await op('select agreed_at is not null from public.donor_availability where user_id=$1', [uid.v1])) && (await don('v1', false)).ok && (await state()) === false && val(await op('select agreed_at is null from public.donor_availability where user_id=$1', [uid.v1])));
check('A8', 'turning off always works, also without details', (await don('v2', false)).ok);
await don('v1', true); for (const w of ['v2', 'o1', 'o2', 'admin']) check(`A9-${w}`, 'nobody else can see who is a donor', (await as(w, 'select * from public.donor_availability')).rows.every((r) => r.user_id === uid[w])); check('A10', 'and nobody writes it directly', !(await as('v1', 'update public.donor_availability set available=true')).ok && !(await as('v1', 'insert into public.donor_availability (user_id,available,agreed_at) values (auth.uid(),true,now())')).ok && !(await anon('select 1 from public.donor_availability')).ok);
await set('v1', { job_title: 'Teacher' }); check('A11', 'other edits keep the choice', (await state()) === true);
for (const [id, o] of [['A12', { blood_group: 'unknown' }], ['A13', { blood_group: null }], ['A14', { district: null }]]) { await set('v1', { blood_group: 'O+', region: 'BD-C', district: 'BD-13' }); await must(don('v1', true), 'on'); await set('v1', o); check(id, 'removing the blood group or the location ends it', (await state()) === false); }
await set('v1', { blood_group: 'O+', region: 'BD-C', district: 'BD-13' }); await must(don('v1', true), 'on'); await must(as('v1', `update public.profiles set country_code='NP' where id=auth.uid()`), 'np'); check('A15', 'a new country clears the place and ends it', (await state()) === false && val(await op('select region is null and district is null and area is null from public.volunteer_details where user_id=$1', [uid.v1])) === true && val(await op('select blood_group from public.volunteer_details where user_id=$1', [uid.v1])) === 'O+');
await set('v1', { region: 'Bagmati', district: 'Kathmandu' }); refused('A15b', 'only Bangladesh for now', await don('v1', true), 'WK_DONOR_INCOMPLETE'); await must(as('v1', `update public.profiles set country_code='BD' where id=auth.uid()`), 'bd'); await set('v1', { region: 'BD-C', district: 'BD-13' }); await must(don('v1', true), 'on'); await must(as('v1', `update public.profiles set country_code='BD', bio='x' where id=auth.uid()`), 'same'); check('A16', 'the same country changes nothing', (await state()) === true);
await must(as('admin', `select public.admin_set_suspension($1,true,'x')`, [uid.v1]), 's'); check('A17', 'a suspension ends it', (await state()) === false); refused('A18', 'and it cannot be turned on', await don('v1', true), 'WK_ACCOUNT_SUSPENDED'); check('A19', 'but off works', (await don('v1', false)).ok); await must(as('admin', `select public.admin_set_suspension($1,false,'x')`, [uid.v1]), 'u'); check('A20', 'lifting the suspension does not turn it on', (await state()) === false);
check('T1', 'the audit log has no blood group', val(await op(`select count(*)::int from public.audit_logs where details::text like '%blood%' or details::text like '%donor%'`)) === 0);
let s = ''; for (const f of ['wk18_suspended_person_access', 'wk17_suspension_access', 'wk20_team_roles', 'wk21_trust', 'wk22_safety', 'wk23_private_reviews', 'wk24_records']) s += await tx(prop(`${f}.sql`)); check('T2', 'the other proposals apply after it, and it rolls back', s === '' && (await tx(rb)) === '' && (await tx(sql)) === '', s);

const pass = results.filter((r) => r.pass).length;
for (const r of results) if (!r.pass) console.log(`FAIL ${r.id} ${r.desc}${r.detail ? ' :: ' + r.detail : ''}`);
console.log(`\n${pass}/${results.length} passed`);
process.exit(pass === results.length ? 0 : 1);
