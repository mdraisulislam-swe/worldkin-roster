-- Rollback for PROPOSAL wk14 (not applied). Removes only what wk14 adds; avatars / org-docs are untouched.
drop policy if exists wk_partner_logos_select_admin on storage.objects;
drop policy if exists wk_partner_logos_delete on storage.objects;
drop policy if exists wk_partner_logos_update on storage.objects;
drop policy if exists wk_partner_logos_insert on storage.objects;
-- The bucket is removed only when empty. On Supabase, empty it first (Dashboard → Storage), never by deleting rows.
delete from storage.buckets b
 where b.id = 'partner-logos'
   and not exists (select 1 from storage.objects o where o.bucket_id = 'partner-logos');
drop table if exists public.partners;   -- drops its triggers, policies and indexes; audit_logs history is kept
