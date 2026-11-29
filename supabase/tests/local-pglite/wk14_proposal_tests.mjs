// Local-only checks for supabase/proposals/wk14_partners.sql (NOT applied to any live database).
// Storage uses the same stand-in schema as storage_check.mjs, with wk07 applied first so the existing
// avatars / org-docs policies are present and can be shown to be untouched.
// Usage: node wk14_proposal_tests.mjs <repo>/supabase
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { freshDb } from './apply.mjs';

const root = process.argv[2];
const { db, failed, error } = await freshDb(join(root, 'migrations'));
if (failed) { console.log('MIGRATION FAILED', failed, error); process.exit(1); }
await db.exec(`
create schema storage;
create table storage.buckets (id text primary key, name text not null, public boolean default false,
  file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets (id),
  name text not null, owner uuid, created_at timestamptz default now(), unique (bucket_id, name));
alter table storage.objects enable row level security;
grant usage on schema storage to anon, authenticated;
grant select, insert, update, delete on storage.objects to anon, authenticated;
create function storage.foldername(name text) returns text[] language plpgsql immutable as $$
declare _parts text[]; begin _parts := string_to_array(name, '/'); return _parts[1:array_length(_parts, 1) - 1]; end $$;
`);
await db.exec('begin;\n' + readFileSync(join(root, 'migrations', '20261125194425_wk07_storage.sql'), 'utf8') + '\ncommit;');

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

const policiesBefore = val(await op(`select string_agg(policyname || ':' || cmd || ':' || coalesce(qual,'') || coalesce(with_check,''), '|' order by policyname) from pg_policies where schemaname='storage'`));
const bucketsBefore = val(await op(`select string_agg(id || ':' || public || ':' || file_size_limit, '|' order by id) from storage.buckets`));
await db.exec('begin;\n' + readFileSync(join(root, 'proposals', 'wk14_partners.sql'), 'utf8') + '\ncommit;');

for (const n of ['admin', 'v1', 'o1']) {
  uid[n] = val(await op(`insert into auth.users (email, raw_user_meta_data, email_confirmed_at) values ($1,$2,now()) returning id`, [`${n}@wk.test`, { full_name: n.toUpperCase() }]));
}
await op(`update public.profiles set platform_role='platform_admin' where id=$1`, [uid.admin]);
const F = '11111111-2222-3333-4444-555555555555';
const LOGO = (folder = F, file = '1764230400000.png') => `https://ekkvwgohpzliwbmjnrth.supabase.co/storage/v1/object/public/partner-logos/${folder}/${file}`;

// --- table: admin writes, public reads active only
const p1 = val(await as('admin', `insert into public.partners (name, website_url, logo_url, display_order) values ('Relief Partner','https://relief.example.org',$1,1) returning id`, [LOGO()]));
const p2 = val(await as('admin', `insert into public.partners (name, is_active) values ('Hidden Partner', false) returning id`));
check('T1', 'platform admin creates partners (active + inactive)', p1 && p2, { p1, p2 });
check('T2', 'anonymous visitor sees only active partners', val(await anon(`select count(*)::int from public.partners`)) === 1);
check('T3', 'signed-in non-admin sees only active partners', val(await as('v1', `select count(*)::int from public.partners`)) === 1);
check('T4', 'platform admin sees all partners', val(await as('admin', `select count(*)::int from public.partners`)) === 2);
err('T5', 'anonymous cannot insert', await anon(`insert into public.partners (name) values ('Anon Co')`), 'permission denied');
err('T6', 'non-admin cannot insert', await as('v1', `insert into public.partners (name) values ('Fake Co')`), 'row-level security');
const u = await as('o1', `update public.partners set name='Hacked' where id=$1`, [p1]);
check('T7', 'non-admin update changes 0 rows', u.ok && u.affected === 0, u);
const d = await as('v1', `delete from public.partners where id=$1`, [p1]);
check('T8', 'non-admin delete removes 0 rows', d.ok && d.affected === 0, d);
err('T9', 'created_by cannot be supplied by the client', await as('admin', `insert into public.partners (name, created_by) values ('Spoof', $1)`, [uid.v1]), 'permission denied');
check('T10', 'created_by is set to the admin automatically', val(await op(`select created_by from public.partners where id=$1`, [p1])) === uid.admin);
err('T11', 'http (non-https) website rejected', await as('admin', `update public.partners set website_url='http://relief.example.org' where id=$1`, [p1]), 'check constraint');
err('T12', 'javascript: website rejected', await as('admin', `update public.partners set website_url='javascript:alert(1)' where id=$1`, [p1]), 'check constraint');
err('T13', 'SVG logo rejected', await as('admin', `update public.partners set logo_url=$2 where id=$1`, [p1, LOGO(F, '1764230400000.svg')]), 'check constraint');
err('T14', 'logo from the avatars bucket rejected', await as('admin', `update public.partners set logo_url=replace($2,'partner-logos','avatars') where id=$1`, [p1, LOGO()]), 'check constraint');
err('T15', 'external logo URL rejected', await as('admin', `update public.partners set logo_url='https://evil.example/x.png' where id=$1`, [p1]), 'check constraint');
check('T16', 'admin toggles a partner inactive', (await as('admin', `update public.partners set is_active=false where id=$1`, [p1])).ok
  && val(await anon(`select count(*)::int from public.partners`)) === 0);
check('T17', 'admin deletes a partner', (await as('admin', `delete from public.partners where id=$1`, [p2])).affected === 1);
const audit = val(await op(`select string_agg(action, ',' order by id) from public.audit_logs where entity_type='partners'`));
check('T18', 'insert / update / delete written to audit_logs', audit === 'insert,insert,update,delete', audit);
check('T19', 'audit actor is the admin', val(await op(`select bool_and(actor_id=$1) from public.audit_logs where entity_type='partners'`, [uid.admin])) === true);

// --- storage: separate bucket, admin-only writes
const bucket = (await op(`select public, file_size_limit, allowed_mime_types::text m from storage.buckets where id='partner-logos'`)).rows[0];
check('S1', 'partner-logos bucket: public, 2 MB, PNG/JPEG/WebP only (no SVG)', bucket?.public === true && Number(bucket.file_size_limit) === 2097152 && bucket.m === '{image/png,image/jpeg,image/webp}', bucket);
const up = await as('admin', `insert into storage.objects (bucket_id, name, owner) values ('partner-logos', $1, auth.uid())`, [`${F}/1764230400000.png`]);
check('S2', 'platform admin uploads a logo into a UUID folder', up.ok, up);
err('S3', 'platform admin cannot upload outside a UUID folder', await as('admin', `insert into storage.objects (bucket_id, name) values ('partner-logos', 'misc/x.png')`), 'row-level security');
err('S4', 'non-admin cannot upload a logo', await as('v1', `insert into storage.objects (bucket_id, name) values ('partner-logos', $1)`, [`${F}/1764230400001.png`]), 'row-level security');
err('S5', 'anonymous cannot upload a logo', await anon(`insert into storage.objects (bucket_id, name) values ('partner-logos', $1)`, [`${F}/1764230400002.png`]), 'row-level security');
const sd = await as('v1', `delete from storage.objects where bucket_id='partner-logos'`);
check('S6', 'non-admin delete removes 0 logo files', sd.ok && sd.affected === 0, sd);
check('S7', 'anonymous cannot list the bucket (0 rows visible)', val(await anon(`select count(*)::int from storage.objects where bucket_id='partner-logos'`)) === 0);
const ownFolder = await as('v1', `insert into storage.objects (bucket_id, name) values ('partner-logos', $1)`, [`${uid.v1}/1764230400003.png`]);
check('S8', 'a user folder does not grant partner-logos writes (avatars rule not reused)', !ownFolder.ok, ownFolder);
const policiesAfter = val(await op(`select string_agg(policyname || ':' || cmd || ':' || coalesce(qual,'') || coalesce(with_check,''), '|' order by policyname) from pg_policies where schemaname='storage' and policyname not like 'wk_partner_logos_%'`));
const bucketsAfter = val(await op(`select string_agg(id || ':' || public || ':' || file_size_limit, '|' order by id) from storage.buckets where id <> 'partner-logos'`));
check('S9', 'existing avatars / org-docs policies and buckets unchanged', policiesBefore === policiesAfter && bucketsBefore === bucketsAfter, { policiesBefore, policiesAfter });

// --- rollback (bucket kept while it still holds a file; removed once empty)
const rbSql = readFileSync(join(root, 'proposals', 'wk14_partners_rollback.sql'), 'utf8');
let rb = { ok: true };
try { await db.exec(`begin;\n${rbSql}\ncommit;`) } catch (e) { rb = { ok: false, msg: e.message } }
const left = (await op(`select (select count(*)::int from pg_tables where schemaname='public' and tablename='partners') t,
  (select count(*)::int from pg_policies where policyname like 'wk_partner_logos_%') p,
  (select count(*)::int from storage.buckets where id='partner-logos') b`)).rows[0];
check('R1', 'rollback drops table + storage policies; keeps a non-empty bucket', rb.ok && left.t === 0 && left.p === 0 && left.b === 1, { rb, left });
await op(`delete from storage.objects where bucket_id='partner-logos'`);
try { await db.exec(`begin;\n${rbSql}\ncommit;`) } catch (e) { rb = { ok: false, msg: e.message } }
check('R2', 'rollback is re-runnable and removes the bucket once empty', rb.ok && val(await op(`select count(*)::int from storage.buckets where id='partner-logos'`)) === 0, rb);
check('R3', 'existing storage policies still intact after rollback', val(await op(`select string_agg(policyname || ':' || cmd || ':' || coalesce(qual,'') || coalesce(with_check,''), '|' order by policyname) from pg_policies where schemaname='storage'`)) === policiesBefore);

const pass = results.filter((r) => r.pass).length;
for (const r of results) console.log(`${r.pass ? 'PASS' : 'FAIL'} ${r.id} ${r.desc}${r.detail ? ' :: ' + r.detail : ''}`);
console.log(`\n${pass}/${results.length} passed`);
process.exit(pass === results.length ? 0 : 1);
