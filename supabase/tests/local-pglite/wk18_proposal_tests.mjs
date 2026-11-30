// Local-only checks for supabase/proposals/wk18_suspended_person_access.sql (NOT applied to any live database).
// Usage: node wk18_proposal_tests.mjs <repo>/supabase
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { freshDb } from './apply.mjs';

const root = process.argv[2];
const sqlOf = (f) => readFileSync(join(root, 'proposals', f), 'utf8');
const W18 = sqlOf('wk18_suspended_person_access.sql'), RB18 = sqlOf('wk18_suspended_person_access_rollback.sql');
const W17 = sqlOf('wk17_suspension_access.sql'), RB17 = sqlOf('wk17_suspension_access_rollback.sql');
const { db, failed, error } = await freshDb(join(root, 'migrations'));
if (failed) { console.log('MIGRATION FAILED', failed, error); process.exit(1); }
// The harness skips wk07 (no storage schema locally): add a stand-in and the real wk07 policies.
const withStorage = (d) => d.exec(`create schema storage;
create table storage.buckets (id text primary key, name text not null, public boolean default false, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets (id), name text not null, owner uuid, unique (bucket_id, name));
alter table storage.objects enable row level security;
grant usage on schema storage to anon, authenticated;
grant select, insert, update, delete on storage.objects to anon, authenticated;
create function storage.foldername(name text) returns text[] language plpgsql immutable as $$
declare p text[]; begin p := string_to_array(name, '/'); return p[1:array_length(p, 1) - 1]; end $$;
` + readFileSync(join(root, 'migrations', '20261125194425_wk07_storage.sql'), 'utf8'));
await withStorage(db);
const results = [], uid = {};
async function run(role, sub, sql, params = []) {
  await db.exec('begin');
  try {
    if (role) {
      await db.exec(`set local role ${role}`);
      await db.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify(sub ? { sub, role } : { role })]);
    }
    const r = await db.query(sql, params); await db.exec('commit'); return { ok: true, rows: r.rows, affected: r.affectedRows };
  } catch (e) { await db.exec('rollback'); return { ok: false, msg: e.message }; }
}
/** Runs as a signed-in person and undoes it, so a test never changes the next one. */
async function tryAs(who, sql, params = []) {
  await db.exec('begin');
  try {
    await db.exec('set local role authenticated');
    await db.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: uid[who], role: 'authenticated' })]);
    const r = await db.query(sql, params); return { ok: true, rows: r.rows, affected: r.affectedRows };
  } catch (e) { return { ok: false, msg: e.message }; } finally { await db.exec('rollback'); }
}
const as = (n, s, p) => run('authenticated', uid[n], s, p), anon = (s, p) => run('anon', null, s, p), op = (s, p) => run(null, null, s, p);
const val = (r) => (r.ok && r.rows[0] ? Object.values(r.rows[0])[0] : undefined);
const check = (id, desc, cond, detail) => results.push({ id, pass: !!cond, desc, detail: cond ? '' : JSON.stringify(detail ?? null).slice(0, 240) });
const ok = (id, desc, r) => check(id, desc, r.ok, r);
const refused = (id, desc, r, code) => check(id, desc, !r.ok && r.msg.includes(code), r);
const must = async (r, what) => { const x = await r; if (!x.ok) { console.log('SETUP FAILED', what, x.msg); process.exit(1); } return x; };
const count = async (who, from, p) => val(await as(who, `select count(*)::int from ${from}`, p));
const tx = async (d, sql) => { try { await d.exec('begin;\n' + sql + '\ncommit;'); return ''; } catch (e) { await d.exec('rollback'); return e.message; } };

// ---- setup: organization A (admin o1, coordinator c1), organization B (admin o2; c1 coordinates it too)
for (const u of ['admin', 'o1', 'c1', 'o2', 'v1', 'v2', 'x1']) uid[u] = val(await must(op(`insert into auth.users (email, raw_user_meta_data, email_confirmed_at) values ($1,$2,now()) returning id`, [`${u}@wk.test`, { full_name: u.toUpperCase() }]), u));
await must(op(`update public.profiles set platform_role='platform_admin' where id=$1`, [uid.admin]), 'admin');
const A = val(await must(as('o1', `select public.create_organization('Org A','org-a','health','BD','d',null)`), 'A'));
const B = val(await must(as('o2', `select public.create_organization('Org B','org-b','health','BD','d',null)`), 'B'));
for (const o of [A, B]) await must(as('admin', `select public.review_organization($1,'verified',null)`, [o]), 'verify');
await must(op(`insert into public.org_members (org_id,user_id,role) values ($1,$2,'coordinator'),($3,$2,'coordinator')`, [A, uid.c1, B]), 'c1');
const mkOpp = async (org, mode) => val(await must(op(`insert into public.opportunities (country_code, city, org_id, title, description, cause, status, selection_mode, created_by)
  values ('BD','Dhaka',$1,'Role','A description long enough for the check.','health','published',$2::public.selection_mode,$3) returning id`, [org, mode, uid.o1]), 'opp'));
const oppA = await mkOpp(A, 'application'), openA = await mkOpp(A, 'open'), oppB = await mkOpp(B, 'open');
const mkShift = async (opp, org, h) => val(await must(op(`insert into public.shifts (opportunity_id, org_id, starts_at, ends_at, capacity, waitlist_limit, status, created_by)
  values ($1,$2, now()+make_interval(hours=>$3), now()+make_interval(hours=>$3+3), 10, 5, 'scheduled', $4) returning id`, [opp, org, h, uid.o1]), 'shift'));
const mkSign = async (sh, who) => val(await must(op(`insert into public.signups (shift_id, org_id, volunteer_id, status, slot, idempotency_key)
  select s.id, s.org_id, $2, 'confirmed', tstzrange(s.starts_at, s.ends_at), gen_random_uuid() from public.shifts s where s.id=$1 returning id`, [sh, uid[who]]), 'signup'));
const future = await mkShift(oppA, A, 72), past = await mkShift(openA, A, -10), other = await mkShift(oppB, B, 100);
const sPast = await mkSign(past, 'v1'), sDone = await mkSign(past, 'v2'), sFuture = await mkSign(future, 'v2'), own = await mkSign(other, 'o1');
const app1 = val(await must(as('v1', `select (public.apply_to_opportunity($1,'private message') ->> 'application_id')::uuid`, [oppA]), 'app'));
await must(as('o1', `select public.record_attendance($1,true,2,null)`, [sDone]), 'history');
await must(op(`insert into public.organization_private (org_id, address) values ($1,'secret') on conflict (org_id) do update set address='secret'`, [A]), 'private');
const ownApp = val(await must(as('o1', `select (public.apply_to_opportunity($1,'own') ->> 'application_id')::uuid`, [await mkOpp(B, 'application')]), 'own app'));

for (const [b, p] of [['avatars', `${A}/1764230400000.png`], ['org-docs', `${A}/reg.pdf`]]) await must(op('insert into storage.objects (bucket_id,name) values ($1,$2)', [b, p]), 'file');
const FILES = [['upload logo', `insert into storage.objects (bucket_id,name) values ('avatars','${A}/1764230400001.png')`], ['upload document', `insert into storage.objects (bucket_id,name) values ('org-docs','${A}/new.pdf')`]];
const suspend = (who, on) => must(as('admin', `select public.admin_set_suspension($1,$2,'test')`, [uid[who], on]), 'suspend');
// Every staff action. Each succeeds for active staff and must fail for a suspended person.
const ACTIONS = [
  ['applicants', 'select * from public.org_applications($1)', [A], 'WK_FORBIDDEN'],
  ['dashboard', 'select public.org_dashboard($1)', [A], 'WK_FORBIDDEN'],
  ['roster', 'select * from public.get_shift_roster($1)', [past], 'WK_SHIFT_NOT_FOUND'],
  ['offer', 'select public.send_offer($1,$2,null)', [app1, future], 'WK_APPLICATION_NOT_FOUND'],
  ['review', `select public.review_application($1,'under_review',null,null)`, [app1], 'WK_APPLICATION_NOT_FOUND'],
  ['attendance (direct)', 'select public.record_attendance($1,true,1,null)', [sPast], 'WK_SIGNUP_NOT_FOUND'],
  ['capacity (direct)', 'select public.update_shift_capacity($1,9)', [future], 'WK_SHIFT_NOT_FOUND'],
  ['cancel shift (direct)', `select public.cancel_shift($1,'x')`, [future], 'WK_SHIFT_NOT_FOUND'],
  ['cancel sign-up (direct)', `select public.cancel_signup($1,'x')`, [sFuture], 'WK_SIGNUP_NOT_FOUND'],
];
const ADMIN_ACTIONS = [
  ['invite', `select public.invite_org_member($1,'new@wk.test','coordinator')`, [A], 'WK_FORBIDDEN'],
  ['remove member', 'select public.remove_org_member($1,$2)', [A, 'c1'], 'WK_FORBIDDEN'],
];
const actions = (who) => (who === 'o1' ? [...ACTIONS, ...ADMIN_ACTIONS] : ACTIONS).map(([n, s, p, c]) => [n, s, p.map((x) => (x === 'c1' ? uid.c1 : x)), c]);
const READS = ['applications where org_id=$1', 'signups where org_id=$1', 'participation_records where org_id=$1', 'organization_private where org_id=$1'];
const WRITES = [['opportunities', `update public.opportunities set title='Changed title' where org_id=$1`], ['shifts', `update public.shifts set title='X' where org_id=$1`], ['organization', `update public.organizations set description='X' where id=$1`], ['private', `update public.organization_private set address='X' where org_id=$1`]];
const NEWROWS = [['listing', `insert into public.opportunities (org_id,title,description,cause,country_code) values ($1,'New','A description long enough.','health','BD')`, [A]],
  ['shift', `insert into public.shifts (opportunity_id,org_id,starts_at,ends_at,capacity) values ($2,$1,now()+interval '50 hours',now()+interval '52 hours',3)`, [A, oppA]]];

// ---- baseline: the gap
await suspend('c1', true); await suspend('o1', true);
for (const who of ['c1', 'o1']) for (const [n, s, p] of actions(who)) ok(`G-${who}-${n}`, 'gap today: a suspended person can still do it', await tryAs(who, s, p));
check('G-reads', 'gap today: and still reads applicants and private details', (await count('o1', 'public.applications where org_id=$1', [A])) > 0 && (await count('o1', 'public.organization_private where org_id=$1', [A])) === 1);
await suspend('c1', false); await suspend('o1', false);

// ---- applying
const tables = async () => val(await op(`select string_agg(t||':'||h, ',' order by t) from (
  select 'org_members' t, md5(string_agg(m::text,'|' order by m::text)) h from public.org_members m union all select 'participation', md5(string_agg(m::text,'|' order by m::text)) from public.participation_records m
  union all select 'applications', md5(string_agg(m::text,'|' order by m::text)) from public.applications m union all select 'signups', md5(string_agg(m::text,'|' order by m::text)) from public.signups m
  union all select 'audit', count(*)::text from public.audit_logs) q`));
const defs = async (d) => Object.fromEntries((await d.query(`select proname||'('||pg_get_function_identity_arguments(oid)||')' n, md5(pg_get_functiondef(oid)) h from pg_proc where pronamespace='public'::regnamespace order by 1`)).rows.map((r) => [r.n, r.h]));
const attrs = async (d) => JSON.stringify((await d.query(`select proname, oid::regprocedure::text s, has_function_privilege('anon',oid,'execute') a, has_function_privilege('authenticated',oid,'execute') b, prosecdef, provolatile, proconfig, proacl::text from pg_proc where pronamespace='public'::regnamespace order by 2`)).rows);
const rel = async (d) => JSON.stringify((await d.query(`select policyname||coalesce(qual,'')||coalesce(with_check,'') x from pg_policies where schemaname in ('public','storage') union all select relname||relkind::text||coalesce(relacl::text,'') from pg_class where relnamespace='public'::regnamespace order by 1`)).rows);
const before = { t: await tables(), d: await defs(db), a: await attrs(db), r: await rel(db) };
check('P0', 'wk17 refuses to run without wk18', (await tx(db, W17)).includes('WK17_REQUIRES_WK18'));
check('P1', 'wk18 applies', (await tx(db, W18)) === '');
const after = await defs(db);
check('P2', 'exactly seven functions changed, none added or removed', Object.keys(after).length === Object.keys(before.d).length
  && Object.keys(after).filter((k) => after[k] !== before.d[k]).map((k) => k.split('(')[0]).sort().join() === 'cancel_shift,cancel_signup,is_org_admin,is_org_member,record_attendance,shares_org_with,update_shift_capacity');
check('P3', 'grants, owner rights, SECURITY DEFINER, volatility and search_path unchanged', (await attrs(db)) === before.a);
check('P4', 'no policy, table or table grant changed', (await rel(db)) === before.r);
check('P5', 'no row changed', (await tables()) === before.t);
const direct = (await db.query(`select distinct proname from pg_proc where pronamespace='public'::regnamespace and prosrc like '%org_members%' order by 1`)).rows.map((r) => r.proname);
const allowed = ['_notify_org_admins', 'accept_org_invite', 'admin_users', 'create_organization', 'is_org_admin', 'is_org_member', 'remove_org_member', 'review_organization', 'shares_org_with', 'tg_audit'];
check('P6', 'no other function reads membership directly (a new one must be reviewed)', direct.length > 0 && direct.every((f) => allowed.includes(f)), direct);
check('P7', 'no policy reads membership directly except the list of one’s own memberships', (await db.query(`select policyname from pg_policies where coalesce(qual,'')||coalesce(with_check,'') like '%org_members%'`)).rows.length === 0);

// ---- active staff keep everything
for (const who of ['c1', 'o1']) for (const [n, s, p] of actions(who)) ok(`N-${who}-${n}`, 'active staff can', await tryAs(who, s, p));
for (const [n, s, p] of ACTIONS) check(`X-${n}`, 'staff of another organization still cannot', !(await tryAs('o2', s, p)).ok);
for (const [n, s, p] of ACTIONS) check(`V-${n}`, 'an ordinary volunteer still cannot', !(await tryAs('v2', s, n.startsWith('cancel sign-up') ? [sPast, ...p.slice(1)] : p)).ok);
for (const [n, s, p, c] of actions('o1').slice(ACTIONS.length)) refused(`N-coord-${n}`, 'an active coordinator is still not an organization admin', await tryAs('c1', s, p.map((x) => (x === uid.c1 ? uid.o1 : x))), c);
check('N-coord-helper', 'and is_org_admin says so', val(await tryAs('c1', 'select public.is_org_admin($1)', [A])) === false && val(await tryAs('o1', 'select public.is_org_admin($1)', [A])) === true);
check('N-people', 'active colleagues see each other', (await count('c1', 'public.profiles where id=$1', [uid.o1])) === 1 && (await count('o1', 'public.profiles where id=$1', [uid.c1])) === 1);
for (const [n, s] of WRITES) check(`N-write-${n}`, 'an active admin can edit', (await tryAs('o1', s, [A])).affected > 0);
for (const [n, s, p] of NEWROWS) ok(`N-new-${n}`, 'an active coordinator can create', await tryAs('c1', s, p));
check('N-storage', 'an active admin may write to the organization folder', val(await tryAs('o1', 'select public.storage_folder_writable($1)', [A])) === true);

for (const [n, s] of FILES) ok(`N-file-${n}`, 'an active admin can', await tryAs('o1', s));
check('N-file-read', 'an active admin reads the document and can delete the logo', (await count('o1', `storage.objects where bucket_id='org-docs'`)) === 1 && (await tryAs('o1', `delete from storage.objects where bucket_id='avatars'`)).affected === 1);

// ---- suspended person
for (const who of ['c1', 'o1']) {
  await suspend(who, true);
  for (const [n, s, p, code] of actions(who)) refused(`S-${who}-${n}`, 'refused', await tryAs(who, s, p), code);
  for (const t of READS) { const own1 = t.startsWith('signups') || t.startsWith('applications') || t.startsWith('participation'); check(`S-${who}-read ${t.split(' ')[0]}`, 'nothing of the organization is visible', (await count(who, `public.${t}${own1 ? ` and volunteer_id <> '${uid[who]}'` : ''}`, [A])) === 0); }
  check(`S-${who}-audit`, 'the audit log is hidden', (await count(who, 'public.audit_logs where org_id=$1', [A])) === 0);
  for (const [n, s] of WRITES) check(`S-${who}-write ${n}`, 'an edit changes nothing', (await tryAs(who, s, [A])).affected === 0);
  for (const [n, s, p] of NEWROWS) refused(`S-${who}-new ${n}`, 'creating is refused', await tryAs(who, s, p), 'row-level security');
  check(`S-${who}-storage`, 'the organization folder is closed, the own folder is not', val(await tryAs(who, 'select public.storage_folder_writable($1)', [A])) === false && val(await tryAs(who, 'select public.storage_folder_writable($1)', [uid[who]])) === true);
  check(`S-${who}-docs`, 'verification documents are closed', val(await tryAs(who, 'select public.storage_org_doc_readable($1)', [A])) === false);
  for (const [n, s] of FILES) refused(`S-${who}-file ${n}`, 'refused by the storage policy', await tryAs(who, s), 'row-level security');
  check(`S-${who}-file read`, 'documents hidden, logo cannot be deleted or changed', (await count(who, `storage.objects where bucket_id='org-docs'`)) === 0 && (await tryAs(who, `delete from storage.objects where bucket_id='avatars'`)).affected === 0);
  ok(`S-${who}-file own`, 'the own photo folder still works', await tryAs(who, `insert into storage.objects (bucket_id,name) values ('avatars','${uid[who]}/1764230400002.png')`));
  check(`S-${who}-people`, 'colleagues hidden, own profile visible', (await count(who, 'public.profiles where id<>$1', [uid[who]])) === 0 && (await count(who, 'public.profiles where id=$1', [uid[who]])) === 1);
  check(`S-${who}-helpers`, 'helpers are false, also for an unknown organization', val(await tryAs(who, `select public.is_org_member($1) or public.is_org_admin($1) or public.is_org_member(gen_random_uuid())`, [A])) === false);
  check(`S-${who}-nounsuspend`, 'cannot lift the own suspension', !(await tryAs(who, `update public.profiles set suspended_at=null where id=$1`, [uid[who]])).ok && !(await tryAs(who, `select public.admin_set_suspension($1,false,'x')`, [uid[who]])).ok);
  ok(`S-${who}-colleague`, 'the colleague is unaffected', await tryAs(who === 'c1' ? 'o1' : 'c1', ACTIONS[0][1], [A]));
  if (who === 'c1') refused('S-c1-second', 'the second organization is closed too', await tryAs('c1', ACTIONS[0][1], [B]), 'WK_FORBIDDEN');
  check(`S-${who}-public`, 'public pages still work', (await count(who, 'public.opportunities where status=$1', ['published'])) > 0 && (await count(who, 'public.organizations where id=$1', [A])) === 1);
  check(`S-${who}-membership`, 'the membership row is kept', val(await op('select count(*)::int from public.org_members where org_id=$1 and user_id=$2', [A, uid[who]])) === 1);
  if (who === 'o1') {
    check('S-own', 'own application, sign-up and record stay readable', (await count('o1', 'public.applications where id=$1', [ownApp])) === 1 && (await count('o1', 'public.signups where id=$1', [own])) === 1);
    ok('S-own-cancel', 'and the own sign-up can still be cancelled', await tryAs('o1', `select public.cancel_signup($1,'x')`, [own]));
    ok('S-own-withdraw', 'and the own application withdrawn', await tryAs('o1', 'select public.withdraw_application($1)', [ownApp]));
    refused('S-admin-review', 'recording attendance stays staff-only, also for a platform administrator', await tryAs('admin', ACTIONS[5][1], [sPast]), 'WK_SIGNUP_NOT_FOUND');
    ok('S-vol', 'a volunteer can still cancel with a suspended organizer', await tryAs('v2', `select public.cancel_signup($1,null)`, [sFuture]));
  }
  await suspend(who, false);
  for (const [n, s, p] of actions(who)) ok(`L-${who}-${n}`, 'restored when the suspension is lifted', await tryAs(who, s, p));
}
// An invitation accepted while suspended gives no access until the suspension ends.
const inv = val(await must(as('o1', `select (public.invite_org_member($1,'x1@wk.test','org_admin'))::text`, [A]), 'invite'));
const invId = val(await op(`select id from public.org_invites where email='x1@wk.test'`));
await suspend('x1', true);
await as('x1', 'select public.accept_org_invite($1)', [invId]);
refused('I1', 'an invitation accepted while suspended gives no access', await tryAs('x1', ACTIONS[0][1], [A]), 'WK_FORBIDDEN');
check('I2', 'signed-out visitors: helpers false, public listings unchanged', val(await anon('select public.is_org_member($1) or public.is_org_admin($1)', [A])) === false && val(await anon(`select count(*)::int from public.opportunities where status='published'`)) >= 3, inv);

// ---- rollback and order with wk17
const { db: d2 } = await freshDb(join(root, 'migrations'));
await withStorage(d2);
const all = async () => JSON.stringify([await defs(d2), await attrs(d2), await rel(d2)]);
const base = await all();
check('R1', 'apply, then roll back: every definition, grant and policy exactly as before', (await tx(d2, W18)) === '' && (await tx(d2, RB18)) === '' && (await all()) === base);
check('R2', 'it can be applied again, and twice', (await tx(d2, W18)) === '' && (await tx(d2, W18)) === '');
const with18 = await all();
check('R3', 'wk17 applies on top', (await tx(d2, W17)) === '');
check('R4', 'wk18 cannot be rolled back while wk17 is applied', (await tx(d2, RB18)).includes('WK18_ROLLBACK_BLOCKED'));
check('R5', 'rolling wk17 back returns exactly to wk18', (await tx(d2, RB17)) === '' && (await all()) === with18);
check('R6', 'and wk18 then rolls back exactly', (await tx(d2, RB18)) === '' && (await all()) === base);

const pass = results.filter((r) => r.pass).length;
for (const r of results) if (!r.pass || process.argv[3] === '-v') console.log(`${r.pass ? 'PASS' : 'FAIL'} ${r.id} ${r.desc}${r.detail ? ' :: ' + r.detail : ''}`);
console.log(`\n${pass}/${results.length} passed`);
process.exit(pass === results.length ? 0 : 1);
