-- =====================================================================================================
-- PROPOSAL wk13 — blood group (private), organization cover banner, opportunity/event banner
-- STATUS: NOT APPLIED. Needs the owner's explicit approval before it is copied into supabase/migrations.
-- Rollback: supabase/proposals/wk13_profile_media_rollback.sql
-- Tested locally only (PGlite 17): supabase/tests/local-pglite/wk13_proposal_tests.mjs
--
-- Design (smallest change, no new bucket, no new storage policy):
--  * Images reuse the existing public `avatars` bucket and its wk07 policies: a user writes only into
--    `<own uid>/`, an organization admin only into `<org id>/`. Bucket limits stay 2 MB, PNG/JPEG/WebP.
--  * New URL columns accept only this project's public `avatars` URL inside the row's own organization
--    folder — no external images (tracking pixels) and no pointing at another organization's files.
--  * Blood group lives in `profile_private`, whose existing RLS allows only the owner (and platform
--    admins) to read; no RPC, view or organization query exposes it.
-- =====================================================================================================

-- 1. Blood group (optional, private)
alter table public.profile_private
  add column blood_group text check (blood_group in ('A+','A-','B+','B-','AB+','AB-','O+','O-'));
grant insert (blood_group) on public.profile_private to authenticated;
grant update (blood_group) on public.profile_private to authenticated;

-- 2. Organization cover banner (org admins only, by the existing organizations_update_admin policy)
alter table public.organizations
  add column cover_url text check (
    cover_url ~ ('^https://[a-z0-9]{20}\.supabase\.co/storage/v1/object/public/avatars/' || id::text || '/[0-9]{10,16}\.(png|jpeg|webp)$')
  );
grant update (cover_url) on public.organizations to authenticated;

-- 3. Opportunity banner, shown on the opportunity and its event pages (staff, by the existing policies)
alter table public.opportunities
  add column banner_url text check (
    banner_url ~ ('^https://[a-z0-9]{20}\.supabase\.co/storage/v1/object/public/avatars/' || org_id::text || '/[0-9]{10,16}\.(png|jpeg|webp)$')
  );
grant insert (banner_url) on public.opportunities to authenticated;
grant update (banner_url) on public.opportunities to authenticated;
