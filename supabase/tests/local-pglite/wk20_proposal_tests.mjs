// Local-only checks for supabase/proposals/wk20_team_roles.sql (NOT applied to any live database).
// Usage: node wk20_proposal_tests.mjs <repo>/supabase
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { freshDb } from './apply.mjs';

const root = process.argv[2], prop = (f) => readFileSync(join(root, 'proposals', f), 'utf8');
const W20 = prop('wk20_team_roles.sql'), RB20 = prop('wk20_team_roles_rollback.sql');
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
const as = (n, s, p) => run('authenticated', uid[n], s, p), tryAs = (n, s, p) => run('authenticated', uid[n], s, p, true), op = (s, p) => run(null, null, s, p);
const val = (r) => (r.ok && r.rows[0] ? Object.values(r.rows[0])[0] : undefined);
const check = (id, desc, cond, d) => results.push({ id, pass: !!cond, desc, detail: cond ? '' : JSON.stringify(d ?? null).slice(0, 220) });
const ok = (id, d, r) => check(id, d, r.ok, r), refused = (id, d, r, c) => check(id, d, !r.ok && r.msg.includes(c), r);
const must = async (r, w) => { const x = await r; if (!x.ok) { console.log('SETUP FAILED', w, x.msg); process.exit(1); } return x; };
const tx = async (d, s) => { try { await d.exec('begin;\n' + s + '\ncommit;'); return ''; } catch (e) { await d.exec('rollback'); return e.message; } };

for (const u of ['admin', 'a1', 'a2', 'c1', 'o2', 'v1']) uid[u] = val(await must(op(`insert into auth.users (email, raw_user_meta_data, email_confirmed_at) values ($1,$2,now()) returning id`, [`${u}@wk.test`, { full_name: u.toUpperCase() }]), u));
await must(op(`update public.profiles set platform_role='platform_admin' where id=$1`, [uid.admin]), 'admin');
const A = val(await must(as('a1', `select public.create_organization('Org A','org-a','health','BD','d',null)`), 'A'));
const B = val(await must(as('o2', `select public.create_organization('Org B','org-b','health','BD','d',null)`), 'B'));
for (const o of [A, B]) await must(as('admin', `select public.review_organization($1,'verified',null)`, [o]), 'verify');
await must(op(`insert into public.org_members (org_id,user_id,role) values ($1,$2,'org_admin'),($1,$3,'coordinator')`, [A, uid.a2, uid.c1]), 'members');
const opp = val(await must(op(`insert into public.opportunities (country_code,city,org_id,title,description,cause,status,selection_mode,created_by) values ('BD','Dhaka',$1,'Role','A description long enough for the check.','health','published','application',$2) returning id`, [A, uid.a1]), 'opp'));
const mk = async (h) => val(await must(op(`insert into public.shifts (opportunity_id,org_id,starts_at,ends_at,capacity,waitlist_limit,status,created_by) values ($1,$2,now()+make_interval(hours=>$3),now()+make_interval(hours=>$3+2),5,5,'scheduled',$4) returning id`, [opp, A, h, uid.a1]), 'shift'));
const free = await mk(48), offered = await mk(72), signed = await mk(96);
const app = val(await must(as('v1', `select (public.apply_to_opportunity($1,'m') ->> 'application_id')::uuid`, [opp]), 'apply'));
await must(as('a1', `select public.send_offer($1,$2,null)`, [app, offered]), 'offer');
await must(op(`insert into public.signups (shift_id,org_id,volunteer_id,status,slot,idempotency_key) select id,org_id,$2,'confirmed',tstzrange(starts_at,ends_at),gen_random_uuid() from public.shifts where id=$1`, [signed, uid.v1]), 'signup');
const suspend = (w, on) => must(as('admin', `select public.admin_set_suspension($1,$2,'t')`, [uid[w], on]), 'suspend');
const role = (w, o = A) => op('select role::text from public.org_members where org_id=$1 and user_id=$2', [o, uid[w]]).then(val);
const set = (by, who, r, o = A) => as(by, 'select public.set_org_member_role($1,$2,$3::public.org_role)', [o, uid[who], r]);
const leave = (who, o = A) => as(who, 'select public.leave_organization($1)', [o]);
const move = (who, id, h = 1) => tryAs(who, `update public.shifts set starts_at=starts_at+make_interval(hours=>$2), ends_at=ends_at+make_interval(hours=>$2) where id=$1`, [id, h]);
const defs = async (d) => JSON.stringify((await d.query(`select oid::regprocedure::text n, md5(pg_get_functiondef(oid)) h, proacl::text a from pg_proc where pronamespace='public'::regnamespace order by 1`)).rows);
const rel = async (d) => JSON.stringify((await d.query(`select policyname||coalesce(qual,'')||coalesce(with_check,'') x from pg_policies union all select relname||relkind::text||coalesce(relacl::text,'') from pg_class where relnamespace='public'::regnamespace order by 1`)).rows);

check('G1', 'today: no role can be changed by clients', (await tryAs('a1', `update public.org_members set role='coordinator' where org_id=$1`, [A])).ok === false);
const g2 = await move('a1', offered); check('G2', 'gap today: the time of a shift with an open offer can change', g2.ok && g2.affected === 1, g2);
const r0 = await rel(db);
check('P1', 'applies', (await tx(db, W20)) === '');
check('P2', 'no table, policy or table grant changed', (await rel(db)) === r0);
check('P3', 'new functions: signed-in only, search_path pinned', val(await op(`select count(*)::int from pg_proc where pronamespace='public'::regnamespace and proname in ('set_org_member_role','leave_organization') and not has_function_privilege('anon',oid,'execute') and has_function_privilege('authenticated',oid,'execute') and prosecdef and proconfig::text like '%search_path=%'`)) === 2);

// ---- roles
refused('R1', 'a coordinator cannot change roles', await set('c1', 'c1', 'org_admin'), 'WK_FORBIDDEN');
refused('R2', 'another organization’s admin cannot', await set('o2', 'c1', 'org_admin'), 'WK_FORBIDDEN');
refused('R3', 'a volunteer cannot', await set('v1', 'c1', 'org_admin'), 'WK_FORBIDDEN');
refused('R4', 'a platform administrator who is not a member cannot', await set('admin', 'c1', 'org_admin'), 'WK_FORBIDDEN');
refused('R5', 'nobody can be added this way', await set('a1', 'v1', 'org_admin'), 'WK_MEMBER_NOT_FOUND');
refused('R6', 'nor a member of another organization', await set('a1', 'o2', 'org_admin'), 'WK_MEMBER_NOT_FOUND');
refused('R7', 'an empty role is refused', await set('a1', 'c1', null), 'WK_INVALID_INPUT');
check('R8', 'an unknown role is refused', !(await set('a1', 'c1', 'owner')).ok);
check('R9', 'signed-out visitors cannot', !(await run('anon', null, 'select public.set_org_member_role($1,$2,$3)', [A, uid.c1, 'org_admin'])).ok);
refused('R10', 'a signed-in call without a person is refused', await run('authenticated', null, 'select public.leave_organization($1)', [A]), 'WK_AUTH_REQUIRED');
await suspend('a1', true); refused('R11', 'a suspended admin cannot', await set('a1', 'c1', 'org_admin'), 'WK_ACCOUNT_SUSPENDED'); await suspend('a1', false);
await suspend('c1', true); refused('R12', 'a suspended person cannot become an admin', await set('a1', 'c1', 'org_admin'), 'WK_MEMBER_SUSPENDED'); await suspend('c1', false);
check('R13', 'nothing changed so far', (await role('c1')) === 'coordinator' && (await role('a1')) === 'org_admin');
const p = await set('a1', 'c1', 'org_admin'); check('R14', 'an admin promotes a coordinator', p.ok && val(p).changed === true && (await role('c1')) === 'org_admin', p);
ok('R15', 'who then has admin rights', await tryAs('c1', `select public.invite_org_member($1,'n@wk.test','coordinator')`, [A]));
const same = await set('a1', 'c1', 'org_admin'); check('R16', 'repeating it changes nothing', same.ok && val(same).changed === false);
check('R17', 'the person is told, once, and the audit log has it', val(await op(`select count(*)::int from public.notifications where user_id=$1 and kind='org_role'`, [uid.c1])) === 1 && val(await op(`select count(*)::int from public.audit_logs where org_id=$1 and entity_type='org_members' and details->'role'->>'to'='org_admin' and actor_id=$2`, [A, uid.a1])) >= 1);
ok('R18', 'and can be made a coordinator again', await set('a1', 'c1', 'coordinator'));
refused('R19', 'losing admin rights at once', await tryAs('c1', `select public.invite_org_member($1,'n@wk.test','coordinator')`, [A]), 'WK_FORBIDDEN');
refused('R20', 'the only admin cannot step down', await set('o2', 'o2', 'coordinator', B), 'WK_LAST_ADMIN');
await suspend('a2', true); refused('R21', 'a suspended second admin does not count', await set('a1', 'a1', 'coordinator'), 'WK_LAST_ADMIN'); await suspend('a2', false);
check('R22', 'with a second active admin, stepping down works and is not notified to oneself', (await set('a1', 'a1', 'coordinator')).ok && (await role('a1')) === 'coordinator' && val(await op(`select count(*)::int from public.notifications where user_id=$1 and kind='org_role'`, [uid.a1])) === 0);
refused('R23', 'and cannot be undone by oneself', await set('a1', 'a1', 'org_admin'), 'WK_FORBIDDEN');
refused('R24', 'the remaining admin cannot step down', await set('a2', 'a2', 'coordinator'), 'WK_LAST_ADMIN');
ok('R25', 'the remaining admin restores it', await set('a2', 'a1', 'org_admin'));
check('R26', 'an admin may still demote another while one remains', (await tryAs('a1', `select public.set_org_member_role($1,$2,'coordinator')`, [A, uid.a2])).ok);

// ---- leaving
refused('L1', 'not a member', await leave('v1'), 'WK_MEMBER_NOT_FOUND');
refused('L2', 'the only admin cannot leave', await leave('o2', B), 'WK_LAST_ADMIN');
await suspend('a2', true); refused('L3', 'a suspended second admin does not count', await leave('a1'), 'WK_LAST_ADMIN'); ok('L4', 'a suspended admin may leave while an active one stays', await tryAs('a2', 'select public.leave_organization($1)', [A])); await suspend('a2', false);
const before = val(await op(`select count(*)::int from public.org_members`));
ok('L5', 'a coordinator leaves', await leave('c1'));
check('L6', 'only the own membership ended', val(await op('select count(*)::int from public.org_members')) === before - 1 && (await role('c1')) === undefined && (await role('a1')) === 'org_admin');
refused('L7', 'access ends at once', await tryAs('c1', 'select * from public.org_applications($1)', [A]), 'WK_FORBIDDEN');
check('L8', 'the admins are told', val(await op(`select count(*)::int from public.notifications where kind='org_role' and user_id in ($1,$2) and title like 'A member left%'`, [uid.a1, uid.a2])) === 2);
check('L9', 'the audit log has it', val(await op(`select count(*)::int from public.audit_logs where org_id=$1 and entity_type='org_members' and action ilike '%delete%' and actor_id=$2`, [A, uid.c1])) === 1, val(await op(`select string_agg(action,',') from public.audit_logs where entity_type='org_members'`)));
check('L10', 'own volunteer records stay', val(await op(`select count(*)::int from public.profiles where id=$1`, [uid.c1])) === 1);
refused('L11', 'leaving twice', await leave('c1'), 'WK_MEMBER_NOT_FOUND');
ok('L12', 'one of two admins leaves', await leave('a2')); refused('L13', 'the last one cannot', await leave('a1'), 'WK_LAST_ADMIN');

// ---- shift editing
check('S1', 'a free shift can move, a label can change', (await move('a1', free)).affected === 1 && (await tryAs('a1', `update public.shifts set title='New', waitlist_limit=2 where id=$1`, [free])).affected === 1);
refused('S2', 'not while an offer is open', await move('a1', offered), 'WK_SHIFT_HAS_OFFERS');
check('S3', 'its label and waitlist still can', (await tryAs('a1', `update public.shifts set title='New', waitlist_limit=0 where id=$1`, [offered])).affected === 1);
refused('S4', 'not after a sign-up', await move('a1', signed), 'WK_SHIFT_HAS_SIGNUPS');
refused('S5', 'not into the past', await move('a1', free, -200), 'WK_SHIFT_IN_PAST');
check('S6', 'not by others', (await move('o2', free)).affected === 0 && (await move('v1', free)).affected === 0 && (await move('c1', free)).affected === 0);
check('S7', 'capacity, status and organization stay closed to direct edits', !(await tryAs('a1', 'update public.shifts set capacity=9 where id=$1', [free])).ok && !(await tryAs('a1', `update public.shifts set status='cancelled' where id=$1`, [free])).ok && !(await tryAs('a1', 'update public.shifts set org_id=$2 where id=$1', [free, B])).ok);
await op(`update public.offers set expires_at=now()-interval '1 hour', created_at=now()-interval '2 days' where shift_id=$1`, [offered]);
check('S8', 'an expired offer no longer blocks', (await move('a1', offered)).affected === 1, await move('a1', offered));

// ---- rollback and other proposals
const { db: d2 } = await freshDb(join(root, 'migrations'));
const base = [await defs(d2), await rel(d2)];
check('B1', 'apply, roll back: exactly as before', (await tx(d2, W20)) === '' && (await tx(d2, RB20)) === '' && (await defs(d2)) === base[0] && (await rel(d2)) === base[1]);
check('B2', 'works with wk18 and wk17 in both orders', (await tx(d2, W20)) === '' && (await tx(d2, prop('wk18_suspended_person_access.sql'))) === '' && (await tx(d2, prop('wk17_suspension_access.sql'))) === '' && (await tx(d2, RB20)) === '' && (await tx(d2, W20)) === '');

const pass = results.filter((r) => r.pass).length;
for (const r of results) if (!r.pass) console.log(`FAIL ${r.id} ${r.desc}${r.detail ? ' :: ' + r.detail : ''}`);
console.log(`\n${pass}/${results.length} passed`);
process.exit(pass === results.length ? 0 : 1);
