// Local-only checks for supabase/proposals/wk26_donor_requests.sql (NOT applied to any live database).
// Usage: node wk26_proposal_tests.mjs <repo>/supabase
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
const as = (n, s, p) => run('authenticated', uid[n], s, p), anon = (s, p) => run('anon', null, s, p), op = (s, p) => run(null, null, s, p);
const val = (r) => (r.ok && r.rows[0] ? Object.values(r.rows[0])[0] : undefined);
const check = (id, desc, cond, d) => results.push({ id, pass: !!cond, desc, detail: cond ? '' : JSON.stringify(d ?? null).slice(0, 220) });
const refused = (id, d, r, c) => check(id, d, !r.ok && r.msg.includes(c), r);
const must = async (r, w) => { const x = await r; if (!x.ok) { console.log('SETUP FAILED', w, x.msg); process.exit(1); } return x; };
const tx = async (s) => { try { await db.exec('begin;\n' + s + '\ncommit;'); return ''; } catch (e) { await db.exec('rollback'); return e.message; } };
const snap = async () => JSON.stringify((await db.query(`select oid::regprocedure::text x, md5(pg_get_functiondef(oid))||coalesce(proacl::text,'') y from pg_proc where pronamespace='public'::regnamespace union all select policyname, qual from pg_policies union all select relname, relkind::text||coalesce(relacl::text,'') from pg_class where relnamespace='public'::regnamespace union all select tgname::text,'' from pg_trigger where not tgisinternal order by 1,2`)).rows);

const D = Array.from({ length: 7 }, (_, i) => `d${i + 1}`);
for (const u of ['admin', 'q', 'q2', ...D]) uid[u] = val(await must(op(`insert into auth.users (email, raw_user_meta_data, email_confirmed_at) values ($1,$2,now()) returning id`, [`${u}@wk.test`, { full_name: `First${u} Lastname` }]), u));
await must(op(`update public.profiles set platform_role='platform_admin' where id=$1`, [uid.admin]), 'a'); await op(`update public.profiles set country_code='BD'`);
check('P0', 'needs wk25', (await tx(prop('wk26_donor_requests.sql'))).includes('WK26_REQUIRES_WK25')); await must({ ok: (await tx(prop('wk25_profile_details.sql'))) === '' }, 'wk25');
const base = await snap(); check('P1', 'applies, rolls back exactly, applies again', (await tx(prop('wk26_donor_requests.sql'))) === '' && (await tx(prop('wk26_donor_requests_rollback.sql'))) === '' && (await snap()) === base && (await tx(prop('wk26_donor_requests.sql'))) === '');
check('P2', 'visitors can call nothing; tables are closed', val(await op(`select count(*)::int from pg_proc where pronamespace='public'::regnamespace and (proname like '%donor%') and has_function_privilege('anon',oid,'execute')`)) === 0 && !(await as('q', 'select 1 from public.donor_matches')).ok && !(await as('admin', 'select 1 from public.donor_matches')).ok && !(await anon('select 1 from public.donor_requests')).ok && !(await as('q', 'update public.donor_requests set closed_at=null')).ok && !(await as('q', `select public._donors('O+','BD-13',gen_random_uuid())`)).ok);
const donor = async (w, g = 'O+', dist = 'BD-13') => { await must(as(w, `insert into public.volunteer_details (user_id,region,district,blood_group) values (auth.uid(),'BD-C',$1,$2)`, [dist, g]), w); await must(as(w, 'select public.set_donor_available(true,true)'), w); };
const count = async (w = 'q', g = 'O+', dist = 'BD-13') => val(await as(w, 'select public.donor_count($1,$2)', [g, dist]));
const ask = (w, note = 'Needed for an operation at a hospital', days = 2, g = 'O+', dist = 'BD-13') => as(w, `select public.create_donor_request($1,$2,$3,(now() at time zone 'Asia/Dhaka')::date+$4::int)`, [g, dist, note, days]);
// ---- count
for (const w of D.slice(0, 4)) await donor(w); check('C1', 'four donors show nothing', (await count()) === 0); refused('C2', 'and no request is possible', await ask('q'), 'WK_DONOR_TOO_FEW');
await donor('d5'); check('C3', 'five show 5', (await count()) === 5); await donor('d6'); check('C4', 'six still show 5', (await count()) === 5); check('C5', 'a donor does not count themselves', (await count('d1')) === 5); await must(as('d6', 'select public.set_donor_available(false)'), 'off'); check('C6', 'so five including oneself is nothing', (await count('d1')) === 0 && (await count()) === 5);
check('C7', 'other groups and districts are separate', (await count('q', 'A+')) === 0 && (await count('q', 'O+', 'BD-60')) === 0); refused('C8', 'not while suspended', await (async () => { await must(as('admin', `select public.admin_set_suspension($1,true,'x')`, [uid.q2]), 's'); const r = await as('q2', `select public.donor_count('O+','BD-13')`); await must(as('admin', `select public.admin_set_suspension($1,false,'x')`, [uid.q2]), 's'); return r; })(), 'WK_ACCOUNT_SUSPENDED');
await must(as('admin', `select public.admin_set_suspension($1,true,'x')`, [uid.d5]), 's'); check('C9', 'a suspended donor is not counted', (await count()) === 0); await must(as('admin', `select public.admin_set_suspension($1,false,'x')`, [uid.d5]), 's'); check('C10', 'and not added back by itself', (await count()) === 0); await must(as('d5', 'select public.set_donor_available(true,true)'), 'on');
// ---- request
for (const [id, a] of [['R1', ['short']], ['R2', [undefined, -1]], ['R3', [undefined, 15]]]) refused(id, 'invalid note or date', await ask('q', ...a), 'WK_INVALID_INPUT'); check('R4', 'unknown group or district', !(await ask('q', undefined, 2, 'unknown')).ok && !(await ask('q', undefined, 2, 'O+', 'Dhaka')).ok);
const r1 = val(await must(ask('q'), 'r1')); check('R5', 'five donors are asked, nobody else', val(await op('select count(*)::int from public.donor_matches where request_id=$1', [r1])) === 5 && val(await op(`select count(*)::int from public.notifications where kind='donor_request'`)) === 5 && val(await op(`select count(*)::int from public.notifications where kind='donor_request' and body is not null`)) === 0);
refused('R6', 'one open request', await ask('q'), 'WK_DONOR_LIMIT');
const inbox = async (w) => (await as(w, 'select * from public.my_donor_inbox()')).rows, contacts = async (w = 'q', r = r1) => (await as(w, 'select * from public.my_donor_contacts($1)', [r])).rows;
let b = await inbox('d1'); check('R7', 'a donor sees the first name, note and date', b.length === 1 && b[0].first_name === 'Firstq' && Object.keys(b[0]).join() === 'request_id,first_name,blood_group,district,note,needed_by,status' && !JSON.stringify(b).includes('Lastname'));
check('R8', 'others see no inbox; the requester sees no donors', (await inbox('q2')).length === 0 && (await inbox('d6')).length === 0 && (await contacts()).length === 0);
check('R9', 'requests: own and administrators', (await as('q', 'select id from public.donor_requests')).rows.length === 1 && (await as('admin', 'select id from public.donor_requests')).rows.length === 1 && (await as('d1', 'select id from public.donor_requests')).rows.length === 0);
const resp = (w, yes, c = null, r = r1) => as(w, 'select public.respond_donor_request($1,$2,$3)', [r, yes, c]);
refused('R10', 'accepting needs a contact', await resp('d1', true), 'WK_INVALID_INPUT'); refused('R11', 'not someone who was not asked', await resp('d6', false), 'WK_DONOR_REQUEST_NOT_FOUND'); refused('R12', 'an answer is needed', await resp('d1', null), 'WK_INVALID_INPUT');
check('R13', 'accept shares that contact only', (await resp('d1', true, ' 01700000001 ')).ok && JSON.stringify(await contacts()) === JSON.stringify([{ first_name: 'Firstd1', contact: '01700000001' }])); check('R14', 'decline shares nothing', (await resp('d2', false)).ok && (await contacts()).length === 1 && (await inbox('d2')).length === 0);
for (const w of ['q2', 'd2', 'admin']) check(`R15-${w}`, 'nobody else sees contacts', (await contacts(w)).length === 0);
refused('R16', 'declined stays declined', await resp('d2', true, '01700000002'), 'WK_DONOR_REQUEST_NOT_FOUND'); check('R17', 'the requester is told, without a name', val(await op(`select count(*)::int from public.notifications where user_id=$1 and title='Someone accepted your request' and body is null`, [uid.q])) === 1);
check('R18', 'withdrawing deletes the contact', (await resp('d1', false)).ok && (await contacts()).length === 0 && val(await op('select count(*)::int from public.donor_matches where contact is not null')) === 0);
await must(resp('d3', true, '01700000003'), 'd3'); await must(as('d3', 'select public.set_donor_available(false)'), 'off'); check('R19', 'turning off withdraws and deletes', (await contacts()).length === 0 && (await inbox('d3')).length === 0 && val(await op('select count(*)::int from public.donor_matches where contact is not null')) === 0); await must(as('d3', 'select public.set_donor_available(true,true)'), 'on'); check('R20', 'turning on again does not bring it back', (await inbox('d3')).length === 0);
await must(resp('d4', true, '01700000004'), 'd4'); await must(as('admin', `select public.admin_set_suspension($1,true,'x')`, [uid.q]), 's'); check('R21', 'a suspended requester sees nothing, and donors are not asked', (await contacts()).length === 0 && (await inbox('d5')).length === 0); refused('R22', 'and cannot be accepted', await resp('d5', true, '01700000005'), 'WK_DONOR_REQUEST_NOT_FOUND'); await must(as('admin', `select public.admin_set_suspension($1,false,'x')`, [uid.q]), 's');
const close = (w, r = r1) => as(w, 'select public.close_donor_request($1)', [r]); refused('R23', 'only the requester or an administrator closes', await close('d1'), 'WK_DONOR_REQUEST_NOT_FOUND'); check('R24', 'closing deletes contacts', (await close('q')).ok && (await contacts()).length === 0 && val(await op('select count(*)::int from public.donor_matches where contact is not null')) === 0); refused('R25', 'closed stays closed', await resp('d5', true, '01700000005'), 'WK_DONOR_REQUEST_NOT_FOUND'); refused('R26', 'closing twice', await close('q'), 'WK_DONOR_REQUEST_NOT_FOUND');
const r2 = val(await must(ask('q'), 'r2')); await must(resp('d4', true, '01700000004', r2), 'd4'); await op(`update public.donor_requests set needed_by=current_date-3 where id=$1`, [r2]); check('R27', 'after its date nothing is shown', (await contacts('q', r2)).length === 0 && (await inbox('d4')).length === 0); refused('R28', 'and cannot be accepted', await resp('d5', true, '01700000005', r2), 'WK_DONOR_REQUEST_NOT_FOUND');
const r3 = val(await must(ask('q'), 'r3')); check('R29', 'the next use deletes its contact', val(await op('select count(*)::int from public.donor_matches where contact is not null')) === 0); check('R30', 'an administrator can close', (await close('admin', r3)).ok && val(await op(`select count(*)::int from public.audit_logs where entity_type='donor_requests'`)) === 1); refused('R31', 'three in 30 days', await ask('q'), 'WK_DONOR_LIMIT');
check('R32', 'no contact reaches the audit log or notifications', val(await op(`select count(*)::int from public.audit_logs where details::text like '%0170%'`)) === 0 && val(await op(`select count(*)::int from public.notifications where coalesce(body,'')||title like '%0170%'`)) === 0);
let s = ''; for (const f of ['wk18_suspended_person_access', 'wk17_suspension_access', 'wk20_team_roles', 'wk21_trust', 'wk22_safety', 'wk23_private_reviews', 'wk24_records']) s += await tx(prop(`${f}.sql`)); check('T1', 'the other proposals apply after it, and it rolls back', s === '' && (await tx(prop('wk26_donor_requests_rollback.sql'))) === '', s);

const pass = results.filter((r) => r.pass).length;
for (const r of results) if (!r.pass) console.log(`FAIL ${r.id} ${r.desc}${r.detail ? ' :: ' + r.detail : ''}`);
console.log(`\n${pass}/${results.length} passed`);
process.exit(pass === results.length ? 0 : 1);
