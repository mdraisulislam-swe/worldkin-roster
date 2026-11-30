// Local-only checks for supabase/proposals/wk24_records.sql (NOT applied to any live database).
// Usage: node wk24_proposal_tests.mjs <repo>/supabase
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
const check = (id, desc, cond, d) => results.push({ id, pass: !!cond, desc, detail: cond ? '' : JSON.stringify(d ?? null).slice(0, 240) });
const refused = (id, d, r, c) => check(id, d, !r.ok && r.msg.includes(c), r);
const must = async (r, w) => { const x = await r; if (!x.ok) { console.log('SETUP FAILED', w, x.msg); process.exit(1); } return x; };
const tx = async (s) => { try { await db.exec('begin;\n' + s + '\ncommit;'); return ''; } catch (e) { await db.exec('rollback'); return e.message; } };
const snap = async () => JSON.stringify((await db.query(`select oid::regprocedure::text x, md5(pg_get_functiondef(oid))||coalesce(proacl::text,'') y from pg_proc where pronamespace='public'::regnamespace union all select policyname, qual from pg_policies union all select relname, relkind::text||coalesce(relacl::text,'') from pg_class where relnamespace='public'::regnamespace order by 1,2`)).rows);

for (const u of ['admin', 'o1', 'o2', 'v1', 'v2']) uid[u] = val(await must(op(`insert into auth.users (email, raw_user_meta_data, email_confirmed_at) values ($1,$2,now()) returning id`, [`${u}@wk.test`, { full_name: `Person ${u}` }]), u));
await must(op(`update public.profiles set platform_role='platform_admin' where id=$1`, [uid.admin]), 'admin');
await must(op(`update public.profiles set city='Secretcity', bio='private bio' where id=$1`, [uid.v1]), 'p');
const mkOrg = async (who, slug) => { const o = val(await must(as(who, `select public.create_organization($1,$1,'health','BD','d',null)`, [slug]), slug)); await must(as('admin', `select public.review_organization($1,'verified',null)`, [o]), 'verify'); return o; };
const A = await mkOrg('o1', 'org-a'), D = await mkOrg('o2', 'org-d');
let h = 0;
async function part(who, org, hours) {
  h += 1; const boss = org === A ? 'o1' : 'o2';
  const o = val(await must(op(`insert into public.opportunities (country_code,city,org_id,title,description,cause,status,skills_wanted,created_by) values ('BD','Dhaka',$1,$3,'A description long enough for the check.','health','published','{first aid}',$2) returning id`, [org, uid[boss], `Role ${h}`]), 'opp'));
  const s = val(await must(op(`insert into public.shifts (opportunity_id,org_id,starts_at,ends_at,capacity,created_by) values ($1,$2,now()-make_interval(hours=>$4+3),now()-make_interval(hours=>$4),9,$3) returning id`, [o, org, uid[boss], h * 4]), 's'));
  const g = val(await must(op(`insert into public.signups (shift_id,org_id,volunteer_id,status,slot,idempotency_key) select id,org_id,$2,'confirmed',tstzrange(starts_at,ends_at),gen_random_uuid() from public.shifts where id=$1 returning id`, [s, uid[who]]), 'g'));
  await must(as(boss, 'select public.record_attendance($1,true,$2,$3)', [g, hours, 'private staff note']), 'att');
  return val(await op('select id from public.participation_records where signup_id=$1', [g]));
}
const r1 = await part('v1', A, 2), r2 = await part('v1', A, 3), rd = await part('v1', D, 1), rx = await part('v2', A, 2);
check('P0', 'needs wk21', (await tx(prop('wk24_records.sql'))).includes('WK24_REQUIRES_WK21'));
await must({ ok: (await tx(prop('wk21_trust.sql'))) === '' }, 'wk21');
const base = await snap();
check('P1', 'applies', (await tx(prop('wk24_records.sql'))) === '');
check('P2', 'rolls back exactly, applies again', (await tx(prop('wk24_records_rollback.sql'))) === '' && (await snap()) === base && (await tx(prop('wk24_records.sql'))) === '');
const share = (who, p = null, d = null) => as(who, 'select public.create_record_share($1,$2)', [p, d]), open = async (t) => val(await anon('select public.shared_record($1)', [t]));
check('S1', 'nothing is shared by default', val(await op('select count(*)::int from public.record_shares')) === 0);
check('S2', 'visitors cannot create; the list is private and has no secret', !(await anon('select public.create_record_share()')).ok && !(await anon('select id from public.record_shares')).ok && !(await as('v1', 'select token_hash from public.record_shares')).ok && !(await as('v1', 'update public.record_shares set revoked_at=null')).ok);
refused('S3', 'not someone else’s certificate', await share('v1', rx), 'WK_PARTICIPATION_NOT_FOUND'); for (const d of [0, 366, -1]) refused(`S4-${d}`, 'invalid duration', await share('v1', null, d), 'WK_INVALID_INPUT');
const t1 = val(await share('v1')).token; let p = await open(t1);
check('S5', 'the passport shows verified entries only', p?.kind === 'passport' && p.name === 'Person v1' && Number(p.hours) === 6 && p.entries.length === 3 && p.entries[0].opportunity === 'Role 1', p);
check('S6', 'exactly these fields', Object.keys(p).sort().join() === 'checked_at,entries,hours,kind,name' && p.entries.every((e) => Object.keys(e).sort().join() === 'cause,date,hours,opportunity,organization,skills'));
check('S7', 'no private text', !/Secretcity|private bio|private staff note|wk\.test|Dhaka|T\d\d:/.test(JSON.stringify({ ...p, checked_at: 0 })));
check('S8', 'the link is not stored', val(await op(`select count(*)::int from public.record_shares s where s::text like '%'||$1||'%'`, [t1])) === 0 && /^[0-9a-f]{64}$/.test(t1));
const c1 = val(await share('v1', r1)).token, c = await open(c1); check('S9', 'a certificate shows one entry', c?.kind === 'certificate' && c.entries.length === 1 && Number(c.hours) === 2);
for (const bad of [null, '', 'x', t1.toUpperCase(), t1.slice(0, 63), '0'.repeat(64), `${t1}' or true`]) check(`S10-${String(bad).slice(0, 4)}`, 'anything else shows nothing', (await open(bad)) === null);
const t2 = val(await share('v1')).token; check('S11', 'a new link ends the old one, not the certificate', (await open(t1)) === null && (await open(t2)) !== null && (await open(c1)) !== null);
const id2 = val(await as('v1', 'select id from public.record_shares where participation_id is null and revoked_at is null'));
refused('S12', 'others cannot end it', await as('v2', 'select public.revoke_record_share($1)', [id2]), 'WK_SHARE_NOT_FOUND'); check('S13', 'others do not see it', (await as('v2', 'select id from public.record_shares')).rows.length === 0 && (await as('admin', 'select id from public.record_shares')).rows.length === 0);
await must(as('admin', `select public.admin_set_suspension($1,true,'x')`, [uid.v1]), 's'); check('S14', 'a suspended account shows nothing and cannot create', (await open(t2)) === null && (await share('v1')).msg?.includes('WK_ACCOUNT_SUSPENDED')); check('S15', 'but can end a link', (await as('v1', 'select public.revoke_record_share($1)', [id2])).ok); await must(as('admin', `select public.admin_set_suspension($1,false,'x')`, [uid.v1]), 's');
check('S16', 'an ended link stays ended', (await open(t2)) === null); refused('S17', 'once', await as('v1', 'select public.revoke_record_share($1)', [id2]), 'WK_SHARE_NOT_FOUND');
const t3 = val(await share('v1', null, 5)).token; check('S18', 'works until it expires', (await open(t3)) !== null); await op(`update public.record_shares set expires_at=now()-interval '1 second' where expires_at is not null`); check('S19', 'then shows nothing', (await open(t3)) === null);
const t4 = val(await share('v1')).token, cd = val(await share('v1', rd)).token; await must(as('admin', 'select public.admin_set_org_demo($1,true,$2)', [D, 'owner decision, sample']), 'demo');
p = await open(t4); check('S20', 'demo organizations leave the passport and have no certificate', p.entries.length === 2 && Number(p.hours) === 5 && (await open(cd)) === null);
await op('update public.profiles set is_demo=true where id=$1', [uid.v2]); const tv = val(await share('v2')).token; check('S21', 'a demo account shows nothing', (await open(tv)) === null);
// ---- organization checks
const oc = async (org = A) => (await anon('select * from public.public_org_checks($1)', [org])).rows; check('C1', 'none at first', (await oc()).length === 0);
const id = val(await must(as('admin', 'select public.admin_record_org_check($1,$2,$3,null)', [A, 'group_confirmed', 'secret evidence text']), 'c')); let k = await oc();
check('C2', 'kind and date only', k.length === 1 && Object.keys(k[0]).join() === 'kind,checked_on' && k[0].kind === 'group_confirmed'); check('C3', 'one line for each kind', (await as('admin', 'select public.admin_record_org_check($1,$2,$3,null)', [A, 'group_confirmed', 'another evidence text'])).ok && (await oc()).length === 1);
await must(as('admin', `select public.review_organization($1,'suspended','reason')`, [A]), 's'); check('C4', 'a suspended organization shows none', (await oc()).length === 0); await must(as('admin', `select public.review_organization($1,'verified',null)`, [A]), 'v');
for (const x of (await op('select id from public.organization_checks')).rows) await must(as('admin', 'select public.admin_revoke_org_check($1,$2)', [x.id, 'no longer valid, sorry']), 'r'); check('C5', 'a revoked check is not shown', (await oc()).length === 0, id);
// ---- corrected hours
check('W1', 'with wk18 and wk17', (await tx(prop('wk18_suspended_person_access.sql'))) === '' && (await tx(prop('wk17_suspension_access.sql'))) === ''); await must(as('admin', `select public.admin_correct_attendance($1,2,0,'reason long enough','evidence long enough')`, [r1]), 'correct');
p = await open(t4); check('W2', 'a reversed record disappears everywhere', p.entries.length === 1 && Number(p.hours) === 3 && (await open(c1)) === null, p); check('W3', 'wk24 rolls back and applies again after wk17', (await tx(prop('wk24_records_rollback.sql'))) === '' && (await tx(prop('wk24_records.sql'))) === '', r2);

const pass = results.filter((r) => r.pass).length;
for (const r of results) if (!r.pass) console.log(`FAIL ${r.id} ${r.desc}${r.detail ? ' :: ' + r.detail : ''}`);
console.log(`\n${pass}/${results.length} passed`);
process.exit(pass === results.length ? 0 : 1);
