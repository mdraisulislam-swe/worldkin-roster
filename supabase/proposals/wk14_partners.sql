-- =====================================================================================================
-- PROPOSAL wk14 — Collaboration partners (admin-managed, shown on the homepage)
-- STATUS: NOT APPLIED. Needs the owner's explicit approval before it is copied into supabase/migrations.
-- Rollback: supabase/proposals/wk14_partners_rollback.sql
-- Tested locally only (PGlite 17): supabase/tests/local-pglite/wk14_proposal_tests.mjs
--
-- Decisions (owner, 2026-11-30): admin-only management; is_active only (no approval workflow);
-- public sees active partners only; logos PNG / JPEG / WebP (no SVG); separate bucket from `avatars`.
-- Additive only: one table, one bucket, four storage policies. No existing object is altered.
-- =====================================================================================================

-- 1. Table -------------------------------------------------------------------------------------------
create table public.partners (
  id            uuid primary key default gen_random_uuid(),
  name          text not null check (char_length(btrim(name)) between 2 and 120),
  website_url   text check (char_length(website_url) <= 300 and website_url ~ '^https://[A-Za-z0-9.-]+\.[A-Za-z]{2,}(/[^\s]*)?$'),
  description   text check (char_length(description) <= 300),
  -- Only this project's public partner-logos URL: <uuid folder>/<timestamp>.(png|jpeg|webp). No SVG, no external images.
  logo_url      text check (logo_url ~ '^https://[a-z0-9]{20}\.supabase\.co/storage/v1/object/public/partner-logos/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9]{10,16}\.(png|jpeg|webp)$'),
  display_order integer not null default 0 check (display_order between 0 and 10000),
  is_active     boolean not null default true,
  created_by    uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index partners_active_order_idx on public.partners (display_order, name) where is_active;
create index partners_created_by_idx on public.partners (created_by);

create trigger partners_set_updated_at before update on public.partners
  for each row execute function public.tg_set_updated_at();
create trigger partners_audit after insert or update or delete on public.partners
  for each row execute function public.tg_audit();          -- same audit log as organizations / members

-- 2. RLS + grants (same pattern as wk03: revoke defaults, grant explicit columns) ----------------------
alter table public.partners enable row level security;
revoke all on public.partners from anon, authenticated;
grant select on public.partners to anon, authenticated;
grant insert (name, website_url, description, logo_url, display_order, is_active) on public.partners to authenticated;
grant update (name, website_url, description, logo_url, display_order, is_active) on public.partners to authenticated;
grant delete on public.partners to authenticated;

create policy partners_select_public on public.partners
  for select to anon, authenticated
  using (is_active or public.is_platform_admin());
create policy partners_insert_admin on public.partners
  for insert to authenticated with check (public.is_platform_admin());
create policy partners_update_admin on public.partners
  for update to authenticated using (public.is_platform_admin()) with check (public.is_platform_admin());
create policy partners_delete_admin on public.partners
  for delete to authenticated using (public.is_platform_admin());

-- 3. Storage: separate public bucket; only platform admins write -----------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('partner-logos', 'partner-logos', true, 2097152, array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do nothing;

-- Public read works through the public bucket URL (no anon SELECT policy, so the bucket cannot be listed).
-- Writes must go into a UUID-named folder: partner-logos/<uuid>/<file>.
create policy wk_partner_logos_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'partner-logos' and public.is_platform_admin()
              and (storage.foldername(name))[1] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$');
create policy wk_partner_logos_update on storage.objects for update to authenticated
  using (bucket_id = 'partner-logos' and public.is_platform_admin())
  with check (bucket_id = 'partner-logos' and public.is_platform_admin());
create policy wk_partner_logos_delete on storage.objects for delete to authenticated
  using (bucket_id = 'partner-logos' and public.is_platform_admin());
-- Storage needs SELECT for upsert / delete; admins only.
create policy wk_partner_logos_select_admin on storage.objects for select to authenticated
  using (bucket_id = 'partner-logos' and public.is_platform_admin());
