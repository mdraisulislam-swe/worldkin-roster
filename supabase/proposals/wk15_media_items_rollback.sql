-- Rollback for PROPOSAL wk15 (not applied). Removes only what wk15 adds; avatars / org-docs / partner-logos untouched.
drop policy if exists wk_media_thumbs_select_admin on storage.objects;
drop policy if exists wk_media_thumbs_delete on storage.objects;
drop policy if exists wk_media_thumbs_update on storage.objects;
drop policy if exists wk_media_thumbs_insert on storage.objects;
-- The bucket is removed only when empty. On Supabase, empty it first (Dashboard → Storage), never by deleting rows.
delete from storage.buckets b
 where b.id = 'media-thumbs'
   and not exists (select 1 from storage.objects o where o.bucket_id = 'media-thumbs');
drop table if exists public.media_items;   -- drops its triggers, policies and indexes; audit_logs history is kept
