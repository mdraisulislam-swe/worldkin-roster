// Local-only checks for supabase/proposals/wk13_profile_media.sql (NOT applied to any live database).
// Usage: node wk13_proposal_tests.mjs <repo>/supabase
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { freshDb } from './apply.mjs';

const root = process.argv[2];
const { db, failed, error } = await freshDb(join(root, 'migrations'));
if (failed) { console.log('MIGRATION FAILED', failed, error); process.exit(1); }
await db.exec('begin;\n' + readFileSync(join(root, 'proposals', 'wk13_profile_media.sql'), 'utf8') + '\ncommit;');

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
const as = (n, s, p) => run('authenticated', uid[n], s, p);
const anon = (s, p) => run('anon', null, s, p);
const op = (s, p) => run(null, null, s, p);
const check = (id, desc, cond, detail) => results.push({ id, pass: !!cond, desc, detail: cond ? '' : JSON.stringify(detail ?? null).slice(0, 240) });
const err = (id, desc, r, needle) => check(id, desc, !r.ok && String(r.msg).includes(needle), r);
const val = (r) => (r.ok && r.rows[0] ? Object.values(r.rows[0])[0] : undefined);

for (const n of ['admin', 'o1', 'c1', 'o2', 'v1', 'v2']) {
  uid[n] = val(await op(`insert into auth.users (email, raw_user_meta_data, email_confirmed_at) values ($1,$2,now()) returning id`, [`${n}@wk.test`, { full_name: n.toUpperCase() }]));
}
await op(`update public.profiles set platform_role='platform_admin' where id=$1`, [uid.admin]);
const org1 = val(await as('o1', `select public.create_organization('Relief One','relief-one','humanitarian','BD','desc',null)`));
const org2 = val(await as('o2', `select public.create_organization('Relief Two','relief-two','humanitarian','BD','desc',null)`));
await op(`insert into public.org_members (org_id, user_id, role) values ($1,$2,'coordinator')`, [org1, uid.c1]);
check('SETUP', 'two organizations + a coordinator', org1 && org2);
const URL = (folder, f = '1764230400000.webp') => `https://ekkvwgohpzliwbmjnrth.supabase.co/storage/v1/object/public/avatars/${folder}/${f}`;

// --- blood group: private
const ins = await as('v1', `insert into public.profile_private (id, blood_group) values (auth.uid(), 'O+') on conflict (id) do update set blood_group = excluded.blood_group`);
check('B1', 'owner saves blood group', ins.ok, ins);
check('B2', 'owner reads own blood group', val(await as('v1', `select blood_group from public.profile_private where id=auth.uid()`)) === 'O+');
err('B3', 'invalid blood group rejected', await as('v1', `update public.profile_private set blood_group='Z+' where id=auth.uid()`), 'check constraint');
check('B4', 'another volunteer cannot read it', val(await as('v2', `select count(*)::int from public.profile_private where id=$1`, [uid.v1])) === 0);
check('B5', 'organization admin cannot read it', val(await as('o1', `select count(*)::int from public.profile_private where id=$1`, [uid.v1])) === 0);
err('B6', 'anonymous cannot read it', await anon(`select blood_group from public.profile_private`), 'permission denied');
check('B7', 'platform admin can read it (existing policy)', val(await as('admin', `select blood_group from public.profile_private where id=$1`, [uid.v1])) === 'O+');
const other = await as('v2', `update public.profile_private set blood_group='A+' where id=$1`, [uid.v1]);
check('B8', 'another user cannot change it (0 rows)', other.ok && other.affected === 0, other);
check('B9', 'clearing it is allowed', (await as('v1', `update public.profile_private set blood_group=null where id=auth.uid()`)).ok);

// --- organization cover
check('C1', 'org admin sets cover in own folder', (await as('o1', `update public.organizations set cover_url=$2 where id=$1`, [org1, URL(org1)])).ok);
err('C2', 'cover pointing at another organization folder rejected', await as('o1', `update public.organizations set cover_url=$2 where id=$1`, [org1, URL(org2)]), 'check constraint');
err('C3', 'external image URL rejected', await as('o1', `update public.organizations set cover_url='https://evil.example/x.png' where id=$1`, [org1]), 'check constraint');
const c4 = await as('o1', `update public.organizations set cover_url=$2 where id=$1`, [org2, URL(org2)]);
check('C4', 'admin of org1 cannot change org2 cover (0 rows)', c4.ok && c4.affected === 0, c4);
const c5 = await as('c1', `update public.organizations set cover_url=null where id=$1`, [org1]);
check('C5', 'coordinator cannot change cover (0 rows)', c5.ok && c5.affected === 0, c5);
check('C6', 'org admin removes cover', (await as('o1', `update public.organizations set cover_url=null where id=$1`, [org1])).ok);

// --- opportunity banner
const opp = val(await as('o1', `insert into public.opportunities (org_id, title, description, cause, country_code) values ($1,'Banner test','A description long enough for the check.','humanitarian','BD') returning id`, [org1]));
check('E0', 'staff creates an opportunity without a banner (unchanged flow)', !!opp, opp);
check('E1', 'staff sets banner in own org folder', (await as('c1', `update public.opportunities set banner_url=$2 where id=$1`, [opp, URL(org1)])).ok);
err('E2', 'banner in another org folder rejected', await as('o1', `update public.opportunities set banner_url=$2 where id=$1`, [opp, URL(org2)]), 'check constraint');
const e3 = await as('o2', `update public.opportunities set banner_url=$2 where id=$1`, [opp, URL(org1)]);
check('E3', 'other organization cannot change the banner (0 rows)', e3.ok && e3.affected === 0, e3);
err('E4', 'path traversal / wrong extension rejected', await as('o1', `update public.opportunities set banner_url=$2 where id=$1`, [opp, URL(org1, '../x.svg')]), 'check constraint');
check('E5', 'banner removed', (await as('o1', `update public.opportunities set banner_url=null where id=$1`, [opp])).ok);

// --- rollback
let rb = { ok: true };
try { await db.exec(`begin;\n${readFileSync(join(root, 'proposals', 'wk13_profile_media_rollback.sql'), 'utf8')}\ncommit;`) } catch (e) { rb = { ok: false, msg: e.message } }
const cols = val(await op(`select count(*)::int from information_schema.columns where table_schema='public' and column_name in ('blood_group','cover_url','banner_url')`));
check('R1', 'rollback removes the three columns', rb.ok && cols === 0, { rb, cols });

const pass = results.filter((r) => r.pass).length;
for (const r of results) console.log(`${r.pass ? 'PASS' : 'FAIL'} ${r.id} ${r.desc}${r.detail ? ' :: ' + r.detail : ''}`);
console.log(`\n${pass}/${results.length} passed`);
process.exit(pass === results.length ? 0 : 1);
