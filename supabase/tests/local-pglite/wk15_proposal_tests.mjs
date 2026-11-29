// Local-only checks for supabase/proposals/wk15_media_items.sql (NOT applied to any live database).
// Same storage stand-in as storage_check.mjs / wk14, with wk07 applied first so existing policies are present.
// Usage: node wk15_proposal_tests.mjs <repo>/supabase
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
const POL = `select string_agg(policyname || ':' || cmd || ':' || coalesce(qual,'') || coalesce(with_check,''), '|' order by policyname) from pg_policies where schemaname='storage'`;

const policiesBefore = val(await op(POL));
const bucketsBefore = val(await op(`select string_agg(id || ':' || public || ':' || file_size_limit, '|' order by id) from storage.buckets`));
await db.exec('begin;\n' + readFileSync(join(root, 'proposals', 'wk15_media_items.sql'), 'utf8') + '\ncommit;');

for (const n of ['admin', 'v1', 'o1']) {
  uid[n] = val(await op(`insert into auth.users (email, raw_user_meta_data, email_confirmed_at) values ($1,$2,now()) returning id`, [`${n}@wk.test`, { full_name: n.toUpperCase() }]));
}
await op(`update public.profiles set platform_role='platform_admin' where id=$1`, [uid.admin]);
const F = '11111111-2222-3333-4444-555555555555';
const THUMB = (file = '1764230400000.webp', bucket = 'media-thumbs') => `https://ekkvwgohpzliwbmjnrth.supabase.co/storage/v1/object/public/${bucket}/${F}/${file}`;
const YT = 'dQw4w9WgXcQ';

// --- admin manages, public reads published only
const v1 = val(await as('admin', `insert into public.media_items (kind, title, youtube_id, status, is_featured) values ('video','Community kitchen day',$1,'published',true) returning id`, [YT]));
const s1 = val(await as('admin', `insert into public.media_items (kind, title, thumbnail_url, link_url, status, display_order) values ('story','Mangrove planting recap',$1,'/events','published',1) returning id`, [THUMB()]));
const d1 = val(await as('admin', `insert into public.media_items (kind, title, youtube_id) values ('video','Draft orientation video',$1) returning id`, [YT]));
check('T1', 'platform admin creates a published video, a published story and a draft', v1 && s1 && d1, { v1, s1, d1 });
check('T2', 'new items default to draft', val(await op(`select status from public.media_items where id=$1`, [d1])) === 'draft');
check('T3', 'anonymous visitor sees only published items (2)', val(await anon(`select count(*)::int from public.media_items`)) === 2);
check('T4', 'signed-in non-admin sees only published items', val(await as('v1', `select count(*)::int from public.media_items`)) === 2);
check('T5', 'admin sees drafts too (preview)', val(await as('admin', `select count(*)::int from public.media_items`)) === 3);
err('T6', 'anonymous cannot insert', await anon(`insert into public.media_items (kind, title, youtube_id) values ('video','Anon video',$1)`, [YT]), 'permission denied');
err('T7', 'non-admin cannot insert', await as('o1', `insert into public.media_items (kind, title, youtube_id) values ('video','Org video',$1)`, [YT]), 'row-level security');
const u = await as('v1', `update public.media_items set title='Hacked title' where id=$1`, [v1]);
check('T8', 'non-admin update changes 0 rows', u.ok && u.affected === 0, u);
const dl = await as('o1', `delete from public.media_items where id=$1`, [s1]);
check('T9', 'non-admin delete removes 0 rows', dl.ok && dl.affected === 0, dl);
const pub = await as('v1', `update public.media_items set status='published' where id=$1`, [d1]);
check('T10', 'non-admin cannot publish a draft (0 rows)', pub.ok && pub.affected === 0, pub);
err('T11', 'created_by cannot be supplied by the client', await as('admin', `insert into public.media_items (kind, title, youtube_id, created_by) values ('video','Spoof',$1,$2)`, [YT, uid.v1]), 'permission denied');
check('T12', 'created_by is set to the admin automatically', val(await op(`select created_by from public.media_items where id=$1`, [v1])) === uid.admin);

// --- validation
for (const [id, bad] of [['V1', 'dQw4w9WgXc'], ['V2', 'dQw4w9WgXcQQ'], ['V3', 'https://youtu.be/dQw4w9WgXcQ'], ['V4', 'dQw4w9<gXcQ']]) {
  err(id, `invalid YouTube ID rejected (${bad})`, await as('admin', `update public.media_items set youtube_id=$2 where id=$1`, [d1, bad]), 'check constraint');
}
err('V5', 'video without a YouTube ID rejected', await as('admin', `insert into public.media_items (kind, title) values ('video','No id video')`), 'media_items_video_has_id');
err('V6', 'story with a YouTube ID rejected', await as('admin', `insert into public.media_items (kind, title, youtube_id, thumbnail_url) values ('story','Story with video',$1,$2)`, [YT, THUMB()]), 'media_items_story_no_video');
err('V7', 'story without an image rejected', await as('admin', `insert into public.media_items (kind, title) values ('story','Story without image')`), 'media_items_story_has_image');
err('V8', 'SVG thumbnail rejected', await as('admin', `update public.media_items set thumbnail_url=$2 where id=$1`, [s1, THUMB('1764230400000.svg')]), 'check constraint');
err('V9', 'thumbnail from another bucket rejected', await as('admin', `update public.media_items set thumbnail_url=$2 where id=$1`, [s1, THUMB(undefined, 'avatars')]), 'check constraint');
err('V10', 'external thumbnail rejected', await as('admin', `update public.media_items set thumbnail_url='https://i.ytimg.com/vi/x/hqdefault.jpg' where id=$1`, [s1]), 'check constraint');
err('V11', 'javascript: link rejected', await as('admin', `update public.media_items set link_url='javascript:alert(1)' where id=$1`, [s1]), 'check constraint');
err('V12', 'protocol-relative link rejected', await as('admin', `update public.media_items set link_url='//evil.example' where id=$1`, [s1]), 'check constraint');
err('V13', 'a story cannot be featured', await as('admin', `update public.media_items set is_featured=true where id=$1`, [s1]), 'media_items_featured_video');
err('V14', 'invalid status rejected', await as('admin', `update public.media_items set status='hidden' where id=$1`, [d1]), 'check constraint');

// --- one featured published video
check('F1', 'a draft may be marked featured while a published one is featured', (await as('admin', `update public.media_items set is_featured=true where id=$1`, [d1])).ok);
err('F2', 'publishing a second featured video is rejected', await as('admin', `update public.media_items set status='published' where id=$1`, [d1]), 'media_items_one_featured_idx');
check('F3', 'after un-featuring the first, the second can be published featured',
  (await as('admin', `update public.media_items set is_featured=false where id=$1`, [v1])).ok
  && (await as('admin', `update public.media_items set status='published' where id=$1`, [d1])).ok
  && val(await anon(`select count(*)::int from public.media_items where is_featured`)) === 1);
check('F4', 'unpublishing hides an item from the public', (await as('admin', `update public.media_items set status='draft' where id=$1`, [v1])).ok
  && val(await anon(`select count(*)::int from public.media_items where id=$1`, [v1])) === 0);
check('F5', 'admin deletes an item', (await as('admin', `delete from public.media_items where id=$1`, [v1])).affected === 1);
const audit = val(await op(`select count(*)::int from public.audit_logs where entity_type='media_items'`));
check('A1', 'every insert / update / delete is written to audit_logs', audit >= 8, audit);
check('A2', 'audit actor is the admin', val(await op(`select bool_and(actor_id=$1) from public.audit_logs where entity_type='media_items'`, [uid.admin])) === true);

// --- storage
const bucket = (await op(`select public, file_size_limit, allowed_mime_types::text m from storage.buckets where id='media-thumbs'`)).rows[0];
check('S1', 'media-thumbs bucket: public, 2 MB, PNG/JPEG/WebP only (no SVG)', bucket?.public === true && Number(bucket.file_size_limit) === 2097152 && bucket.m === '{image/png,image/jpeg,image/webp}', bucket);
check('S2', 'platform admin uploads a thumbnail into a UUID folder', (await as('admin', `insert into storage.objects (bucket_id, name, owner) values ('media-thumbs', $1, auth.uid())`, [`${F}/1764230400000.webp`])).ok);
err('S3', 'platform admin cannot upload outside a UUID folder', await as('admin', `insert into storage.objects (bucket_id, name) values ('media-thumbs', 'misc/x.png')`), 'row-level security');
err('S4', 'non-admin cannot upload', await as('v1', `insert into storage.objects (bucket_id, name) values ('media-thumbs', $1)`, [`${F}/1764230400001.png`]), 'row-level security');
err('S5', 'anonymous cannot upload', await anon(`insert into storage.objects (bucket_id, name) values ('media-thumbs', $1)`, [`${F}/1764230400002.png`]), 'row-level security');
const sd = await as('o1', `delete from storage.objects where bucket_id='media-thumbs'`);
check('S6', 'non-admin delete removes 0 files', sd.ok && sd.affected === 0, sd);
check('S7', 'anonymous cannot list the bucket', val(await anon(`select count(*)::int from storage.objects where bucket_id='media-thumbs'`)) === 0);
check('S8', 'a user folder does not grant media-thumbs writes', !(await as('v1', `insert into storage.objects (bucket_id, name) values ('media-thumbs', $1)`, [`${uid.v1}/1764230400003.png`])).ok);
const polAfter = val(await op(POL.replace("schemaname='storage'", "schemaname='storage' and policyname not like 'wk_media_thumbs_%'")));
const bucketsAfter = val(await op(`select string_agg(id || ':' || public || ':' || file_size_limit, '|' order by id) from storage.buckets where id <> 'media-thumbs'`));
check('S9', 'existing storage policies and buckets unchanged', polAfter === policiesBefore && bucketsAfter === bucketsBefore, { policiesBefore, polAfter });

// --- rollback
const rbSql = readFileSync(join(root, 'proposals', 'wk15_media_items_rollback.sql'), 'utf8');
let rb = { ok: true };
try { await db.exec(`begin;\n${rbSql}\ncommit;`) } catch (e) { rb = { ok: false, msg: e.message } }
const left = (await op(`select (select count(*)::int from pg_tables where schemaname='public' and tablename='media_items') t,
  (select count(*)::int from pg_policies where policyname like 'wk_media_thumbs_%') p,
  (select count(*)::int from storage.buckets where id='media-thumbs') b,
  (select count(*)::int from public.audit_logs where entity_type='media_items') a`)).rows[0];
check('R1', 'rollback drops table + storage policies; keeps non-empty bucket and audit history', rb.ok && left.t === 0 && left.p === 0 && left.b === 1 && left.a >= 8, { rb, left });
await op(`delete from storage.objects where bucket_id='media-thumbs'`);
try { await db.exec(`begin;\n${rbSql}\ncommit;`) } catch (e) { rb = { ok: false, msg: e.message } }
check('R2', 'rollback is re-runnable and removes the bucket once empty', rb.ok && val(await op(`select count(*)::int from storage.buckets where id='media-thumbs'`)) === 0, rb);
check('R3', 'existing storage policies intact after rollback', val(await op(POL)) === policiesBefore);

const pass = results.filter((r) => r.pass).length;
for (const r of results) console.log(`${r.pass ? 'PASS' : 'FAIL'} ${r.id} ${r.desc}${r.detail ? ' :: ' + r.detail : ''}`);
console.log(`\n${pass}/${results.length} passed`);
process.exit(pass === results.length ? 0 : 1);
