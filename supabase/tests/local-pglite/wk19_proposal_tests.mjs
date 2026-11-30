// Local-only checks for supabase/proposals/wk19_admin_mfa_enforcement.sql (NOT applied to any live database).
// Claims are simulated: this proves the database rule, not that Supabase Auth issues aal2. Usage: node wk19_proposal_tests.mjs <repo>/supabase
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { freshDb } from './apply.mjs';

const root = process.argv[2];
const prop = (f) => readFileSync(join(root, 'proposals', f), 'utf8'), mig = (f) => readFileSync(join(root, 'migrations', f), 'utf8');
const W19 = prop('wk19_admin_mfa_enforcement.sql'), RB19 = prop('wk19_admin_mfa_enforcement_rollback.sql');
// Stand-ins for what Supabase provides: auth.jwt(), auth.mfa_factors, storage; then the migrations the harness skips.
const extras = async (d) => {
  await d.exec(`create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
grant execute on function auth.jwt() to anon, authenticated;
create type auth.factor_type as enum ('totp','webauthn','phone'); create type auth.factor_status as enum ('unverified','verified');
create table auth.mfa_factors (id uuid primary key default gen_random_uuid(), user_id uuid not null, factor_type auth.factor_type not null, status auth.factor_status not null);
create schema storage;
create table storage.buckets (id text primary key, name text not null, public boolean default false, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets (id), name text not null, owner uuid, unique (bucket_id, name));
alter table storage.objects enable row level security; grant usage on schema storage to anon, authenticated; grant select, insert, update, delete on storage.objects to anon, authenticated;
create function storage.foldername(name text) returns text[] language plpgsql immutable as $$ declare p text[]; begin p := string_to_array(name, '/'); return p[1:array_length(p, 1) - 1]; end $$;`);
  for (const f of ['20261125194425_wk07_storage.sql', '20261129183230_wk14_partners.sql', '20261129183306_wk15_media_items.sql']) await d.exec('begin;\n' + mig(f) + '\ncommit;');
};
const { db, failed, error } = await freshDb(join(root, 'migrations'));
if (failed) { console.log('MIGRATION FAILED', failed, error); process.exit(1); }
await extras(db);
const results = [], uid = {};
const now = () => Math.floor(Date.now() / 1000);
const NONE = Symbol('claim absent');
/** Runs as a person with a given session, and undoes it. */
async function tryAs(who, s, sql, params = [], role = 'authenticated') {
  const claims = { role, ...(who ? { sub: uid[who] } : {}), aal: 'aal1', exp: now() + 3600, ...s };
  for (const k of Object.keys(claims)) if (claims[k] === NONE) delete claims[k];
  await db.exec('begin');
  try {
    await db.exec(`set local role ${role}`);
    await db.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify(claims)]);
    const r = await db.query(sql, params); return { ok: true, rows: r.rows, affected: r.affectedRows };
  } catch (e) { return { ok: false, msg: e.message }; } finally { await db.exec('rollback'); }
}
const op = async (s, p = []) => { try { const r = await db.query(s, p); return { ok: true, rows: r.rows }; } catch (e) { return { ok: false, msg: e.message }; } };
const val = (r) => (r.ok && r.rows[0] ? Object.values(r.rows[0])[0] : undefined);
const check = (id, desc, cond, detail) => results.push({ id, pass: !!cond, desc, detail: cond ? '' : JSON.stringify(detail ?? null).slice(0, 220) });
const must = async (r, what) => { const x = await r; if (!x.ok) { console.log('SETUP FAILED', what, x.msg); process.exit(1); } return x; };
const tx = async (d, sql) => { try { await d.exec('begin;\n' + sql + '\ncommit;'); return ''; } catch (e) { await d.exec('rollback'); return e.message; } };
async function keep(who, sql, params = []) { // like tryAs, but committed (setup only; before enforcement)
  await db.exec('begin');
  try { await db.exec('set local role authenticated'); await db.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: uid[who], role: 'authenticated', aal: 'aal1', exp: now() + 3600 })]); const r = await db.query(sql, params); await db.exec('commit'); return { ok: true, rows: r.rows }; } catch (e) { await db.exec('rollback'); return { ok: false, msg: e.message }; }
}

for (const u of ['admin', 'admin2', 'o1', 'c1', 'v1']) uid[u] = val(await must(op(`insert into auth.users (email, raw_user_meta_data, email_confirmed_at) values ($1,$2,now()) returning id`, [`${u}@wk.test`, { full_name: u.toUpperCase() }]), u));
const ORG = val(await must(keep('o1', `select public.create_organization('Org A','org-a','health','BD','d',null)`), 'org'));
await must(op(`update public.profiles set platform_role='platform_admin' where id=$1`, [uid.admin]), 'admin');
const pend = val(await must(keep('v1', `select public.create_organization('Org P','org-p','health','BD','d',null)`), 'pending'));
await must(keep('admin', `select public.review_organization($1,'verified',null)`, [ORG]), 'verify');
await must(op(`insert into public.org_members (org_id,user_id,role) values ($1,$2,'coordinator')`, [ORG, uid.c1]), 'c1');
const opp = val(await must(op(`insert into public.opportunities (country_code, city, org_id, title, description, cause, status, selection_mode, created_by) values ('BD','Dhaka',$1,'Role','A description long enough for the check.','health','published','application',$2) returning id`, [ORG, uid.o1]), 'opp'));
const shift = val(await must(op(`insert into public.shifts (opportunity_id, org_id, starts_at, ends_at, capacity, waitlist_limit, status, created_by) values ($1,$2,now()+interval '3 days',now()+interval '3 days 2 hours',5,5,'scheduled',$3) returning id`, [opp, ORG, uid.o1]), 'shift'));
await must(keep('v1', `select public.apply_to_opportunity($1,'m')`, [opp]), 'apply');
const complaint = val(await must(keep('v1', `select (public.submit_complaint('Subject here','A description that is long enough.',$1,null))::text`, [ORG]), 'complaint'));
const cId = val(await op('select id from public.complaints limit 1'));
await must(op(`insert into public.profile_private (id, phone) values ($1,'01700000000') on conflict (id) do update set phone='01700000000'`, [uid.v1]), 'phone');
await must(op(`insert into public.organization_private (org_id, address) values ($1,'secret') on conflict (org_id) do update set address='secret'`, [ORG]), 'private');
await must(op(`insert into public.partners (name,is_active) values ('Hidden',false)`), 'partner');

// Every administrator power: [name, sql, params, what "allowed" means]
const rows = (r) => r.ok && Number(val(r)) > 0, done = (r) => r.ok, changed = (r) => r.ok && r.affected > 0;
const POWERS = [
  ['review organization', `select public.review_organization($1,'verified',null)`, [pend], done],
  ['suspend a person', `select public.admin_set_suspension($1,true,'reason')`, [uid.v1], done],
  ['list people', 'select * from public.admin_users(null,10,0)', [], done],
  ['overview', 'select public.admin_overview()', [], done],
  ['moderate listing', `select public.admin_moderate_opportunity($1,'reason here')`, [opp], done],
  ['answer complaint', `select public.respond_complaint($1,'in_review','answer')`, [cId], done],
  ['roster', 'select * from public.get_shift_roster($1)', [shift], done],
  ['organization dashboard', 'select public.org_dashboard($1)', [ORG], done],
  ['read people', 'select count(*) from public.profiles where id=$1', [uid.v1], rows],
  ['read private phone', 'select count(*) from public.profile_private where id=$1', [uid.v1], rows],
  ['read private organization details', 'select count(*) from public.organization_private where org_id=$1', [ORG], rows],
  ['read pending organization', 'select count(*) from public.organizations where id=$1', [pend], rows],
  ['read applications', 'select count(*) from public.applications', [], rows],
  ['read complaints', 'select count(*) from public.complaints', [], rows],
  ['read audit log', 'select count(*) from public.audit_logs', [], rows],
  ['read members', 'select count(*) from public.org_members where org_id=$1', [ORG], rows],
  ['read hidden partner', `select count(*) from public.partners where name='Hidden'`, [], rows],
  ['add partner', `insert into public.partners (name) values ('New Partner')`, [], done],
  ['edit partner', `update public.partners set is_active=true`, [], changed],
  ['delete partner', 'delete from public.partners', [], changed],
  ['upload partner logo', `insert into storage.objects (bucket_id,name) values ('partner-logos','11111111-2222-4333-8444-555555555555/1764230400000.png')`, [], done],
  ['read verification documents', 'select count(*) from (select public.storage_org_doc_readable($1) x) q where x', [ORG], rows],
];
const A2 = () => ({ aal: 'aal2', exp: now() + 3600 });
const BAD = [
  ['password only', { aal: 'aal1' }], ['no level', { aal: NONE }], ['empty level', { aal: '' }], ['null level', { aal: null }], ['wrong case', { aal: 'AAL2' }], ['higher unknown level', { aal: 'aal3' }], ['list instead of text', { aal: ['aal2'] }],
  ['expired', { aal: 'aal2', exp: now() - 5 }], ['no expiry', { aal: 'aal2', exp: NONE }], ['null expiry', { aal: 'aal2', exp: null }], ['text expiry', { aal: 'aal2', exp: 'soon' }], ['number in text', { aal: 'aal2', exp: String(now() + 3600) }], ['boolean expiry', { aal: 'aal2', exp: true }],
  ['challenge started, not verified', { aal: 'aal1', amr: [{ method: 'password', timestamp: now() }] }], ['claims to have used a code at aal1', { aal: 'aal1', amr: [{ method: 'totp', timestamp: now() }] }],
];

// ---- baseline
for (const [n, s, p, okIf] of POWERS) check(`G-${n}`, 'today: a password-only administrator can', okIf(await tryAs('admin', {}, s, p)));
for (const [n, s, p, okIf] of POWERS) { const r = await tryAs('v1', A2(), s, p); const own = ['read people', 'read private phone', 'read pending organization', 'read applications', 'read complaints', 'read members', 'read audit log'].includes(n); if (!own) check(`G-v-${n}`, 'a volunteer cannot', !okIf(r), r); }

// ---- safe order: refuses until every administrator has two verified authenticator apps
const defs = async (d) => JSON.stringify((await d.query(`select oid::regprocedure::text n, md5(pg_get_functiondef(oid)) h, proacl::text a, prosecdef s, provolatile v, proconfig::text c from pg_proc where pronamespace='public'::regnamespace order by 1`)).rows);
const rel = async (d) => JSON.stringify((await d.query(`select policyname||coalesce(qual,'')||coalesce(with_check,'') x from pg_policies union all select relname||relkind::text||coalesce(relacl::text,'') from pg_class where relnamespace='public'::regnamespace order by 1`)).rows);
const before = [await defs(db), await rel(db)];
const factor = (who, type, status) => op(`insert into auth.mfa_factors (user_id,factor_type,status) values ($1,$2::auth.factor_type,$3::auth.factor_status)`, [uid[who], type, status]);
const blocked = async (id, why) => { const m = await tx(db, W19); check(id, `refuses: ${why}`, m.includes('WK19_NOT_READY') && (await defs(db)) === before[0], m); };
await blocked('O1', 'no authenticator');
await factor('admin', 'totp', 'verified'); await blocked('O2', 'only one');
await factor('admin', 'totp', 'unverified'); await blocked('O3', 'the second is not verified');
await factor('admin', 'phone', 'verified'); await factor('admin', 'webauthn', 'verified'); await blocked('O4', 'other kinds do not count');
await factor('v1', 'totp', 'verified'); await blocked('O5', 'another person’s authenticator does not count');
await factor('admin', 'totp', 'verified');
await op(`update public.profiles set platform_role='platform_admin' where id=$1`, [uid.admin2]); await blocked('O6', 'a second administrator is not ready');
await op(`update public.profiles set platform_role='volunteer' where id=any($1)`, [[uid.admin, uid.admin2]]); await blocked('O7', 'no administrator at all');
await op(`update public.profiles set platform_role='platform_admin' where id=$1`, [uid.admin]);
check('P1', 'applies when ready', (await tx(db, W19)) === '');
const diff = (a, b) => { const x = JSON.parse(a), y = JSON.parse(b); return y.filter((r, i) => JSON.stringify(r) !== JSON.stringify(x[i])).map((r) => r.n); };
check('P2', 'exactly one function changed', diff(before[0], await defs(db)).join() === 'is_platform_admin()' && JSON.parse(before[0]).length === JSON.parse(await defs(db)).length);
const attr = (s) => JSON.stringify(JSON.parse(s).map((r) => ({ ...r, h: 0 })));
check('P3', 'grants, SECURITY DEFINER, volatility and search_path unchanged; no policy or table changed', attr(before[0]) === attr(await defs(db)) && before[1] === (await rel(db)));
const role = (await db.query(`select proname from pg_proc where pronamespace='public'::regnamespace and prosrc ~ 'platform_role' order by 1`)).rows.map((r) => r.proname);
// submit_complaint / create_organization: who is notified. admin_users: shows the role, behind its own check. admin_set_suspension: protects administrators. platform_stats: counts. tg_profiles_guard: blocks role changes.
check('P4', 'no other function decides administrator power by reading the role', role.length > 0 && role.every((f) => ['is_platform_admin', 'admin_users', 'submit_complaint', 'create_organization', 'admin_set_suspension', 'platform_stats', 'tg_profiles_guard'].includes(f)), role);
check('P5', 'no policy reads the role directly', (await db.query(`select 1 from pg_policies where coalesce(qual,'')||coalesce(with_check,'') like '%platform_role%'`)).rows.length === 0);

// ---- enforcement
for (const [n, s, p, okIf] of POWERS) { const r = await tryAs('admin', A2(), s, p); check(`A-${n}`, 'an administrator with a code can', okIf(r), r); }
for (const [sn, s] of BAD) {
  check(`B-${sn}`, 'is_platform_admin() is false, without an error', val(await tryAs('admin', s, 'select public.is_platform_admin()')) === false);
  for (const [n, q, p, okIf] of POWERS) { const r = await tryAs('admin', s, q, p); check(`B-${sn}-${n}`, 'refused', !okIf(r) && (r.ok || /WK_|row-level security/.test(r.msg)), r); }
}
// ---- account switching and ordinary people
for (const who of ['v1', 'o1', 'c1', 'admin2']) check(`S-${who}`, 'a code never makes another person an administrator', val(await tryAs(who, A2(), 'select public.is_platform_admin()')) === false);
check('S-former', 'a person whose role was removed is refused at once, with a code', val(await tryAs('admin2', A2(), 'select public.is_platform_admin()')) === false);
check('S-anon', 'signed-out visitors: false, also with invented claims', val(await tryAs(null, A2(), 'select public.is_platform_admin()', [], 'anon')) === false && val(await tryAs(null, { aal: NONE, exp: NONE }, 'select public.is_platform_admin()', [], 'anon')) === false);
for (const s of [{ aal: 'aal1' }, A2(), { aal: NONE, exp: NONE }]) {
  const l = JSON.stringify(s.aal?.toString());
  check(`U-v ${l}`, 'a volunteer keeps their own data and actions', rows(await tryAs('v1', s, 'select count(*) from public.profiles where id=$1', [uid.v1])) && rows(await tryAs('v1', s, 'select count(*) from public.applications')) && done(await tryAs('v1', s, 'select public.my_impact()')));
  check(`U-o ${l}`, 'organization staff keep their work', done(await tryAs('o1', s, 'select * from public.org_applications($1)', [ORG])) && done(await tryAs('c1', s, 'select * from public.get_shift_roster($1)', [shift])) && changed(await tryAs('o1', s, `update public.organizations set description='New text' where id=$1`, [ORG])));
}
check('U-admin', 'an administrator without a code keeps the own profile and sees the own role (so the app can ask for the code)', val(await tryAs('admin', {}, 'select platform_role::text from public.profiles where id=$1', [uid.admin])) === 'platform_admin');
check('U-admin-public', 'and public pages', rows(await tryAs('admin', {}, `select count(*) from public.opportunities where status='published'`)));
check('U-anon', 'public pages for visitors', rows(await tryAs(null, {}, `select count(*) from public.opportunities where status='published'`, [], 'anon')) && done(await tryAs(null, {}, 'select * from public.list_organizations(null,null,null,null,10,0)', [], 'anon')));
check('U-role', 'nobody can give themselves the role', !(await tryAs('v1', A2(), `update public.profiles set platform_role='platform_admin' where id=$1`, [uid.v1])).ok);
check('U-factor', 'the authenticator table is not readable by clients', !(await tryAs('admin', A2(), 'select * from auth.mfa_factors')).ok);
check('U-complaint', 'complaints still reach administrators', done(await tryAs('v1', {}, `select public.submit_complaint('Subject two','A description that is long enough.',$1,null)`, [ORG])), complaint);

// ---- wk18 and wk17 on top: the new administrator functions are covered too
check('W1', 'wk18 and wk17 apply on top', (await tx(db, prop('wk18_suspended_person_access.sql'))) === '' && (await tx(db, prop('wk17_suspension_access.sql'))) === '');
check('W2', 'attendance administration needs the code', done(await tryAs('admin', A2(), 'select * from public.admin_attendance_queue($1,10,0)', [ORG])) && !done(await tryAs('admin', {}, 'select * from public.admin_attendance_queue($1,10,0)', [ORG])) && !done(await tryAs('admin', {}, 'select * from public.admin_attendance_records($1,10,0)', [ORG])));

// ---- rollback
const { db: d2 } = await freshDb(join(root, 'migrations')); await extras(d2);
const base = [await defs(d2), await rel(d2)];
const u = (await d2.query(`insert into auth.users (email, raw_user_meta_data, email_confirmed_at) values ('a@wk.test','{"full_name":"A"}',now()) returning id`)).rows[0].id;
await d2.query(`update public.profiles set platform_role='platform_admin' where id=$1`, [u]);
await d2.query(`insert into auth.mfa_factors (user_id,factor_type,status) values ($1,'totp','verified'),($1,'totp','verified')`, [u]);
check('R1', 'apply, roll back: exactly as before', (await tx(d2, W19)) === '' && (await defs(d2)) !== base[0] && (await tx(d2, RB19)) === '' && (await defs(d2)) === base[0] && (await rel(d2)) === base[1]);
check('R2', 'it can be applied again, and twice', (await tx(d2, W19)) === '' && (await tx(d2, W19)) === '');
await d2.query('delete from auth.mfa_factors');
check('R3', 'the rollback works when every authenticator is lost', (await tx(d2, RB19)) === '' && (await defs(d2)) === base[0]);

const pass = results.filter((r) => r.pass).length;
for (const r of results) if (!r.pass || process.argv[3] === '-v') console.log(`${r.pass ? 'PASS' : 'FAIL'} ${r.id} ${r.desc}${r.detail ? ' :: ' + r.detail : ''}`);
console.log(`\n${pass}/${results.length} passed`);
process.exit(pass === results.length ? 0 : 1);
