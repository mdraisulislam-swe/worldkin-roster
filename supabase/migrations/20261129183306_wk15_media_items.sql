-- =====================================================================================================
-- PROPOSAL wk15 — Stories & Media (admin-managed homepage / gallery items)
-- Applied with the owner's explicit approval (2026-11-30). Rollback: supabase/proposals/wk15_media_items_rollback.sql
-- Decisions: platform admins only; YouTube embeds (validated IDs), no video uploads; thumbnails PNG/JPEG/WebP;
-- one featured published video. Independent of wk14; additive only.
-- =====================================================================================================

create table public.media_items (
  id            uuid primary key default gen_random_uuid(),
  kind          text not null check (kind in ('video', 'story')),
  title         text not null check (char_length(btrim(title)) between 3 and 120),
  description   text check (char_length(description) <= 500),
  youtube_id    text check (youtube_id ~ '^[A-Za-z0-9_-]{11}$'),
  thumbnail_url text check (thumbnail_url ~ '^https://[a-z0-9]{20}\.supabase\.co/storage/v1/object/public/media-thumbs/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9]{10,16}\.(png|jpeg|webp)$'),
  link_url      text check (char_length(link_url) <= 300 and (link_url ~ '^/[A-Za-z0-9][A-Za-z0-9/_?=&.-]*$' or link_url ~ '^https://[A-Za-z0-9.-]+\.[A-Za-z]{2,}(/[^\s]*)?$')),
  display_order integer not null default 0 check (display_order between 0 and 10000),
  is_featured   boolean not null default false,
  status        text not null default 'draft' check (status in ('draft', 'published')),
  created_by    uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint media_items_video_has_id   check (kind <> 'video' or youtube_id is not null),
  constraint media_items_story_no_video check (kind <> 'story' or youtube_id is null),
  constraint media_items_story_has_image check (kind <> 'story' or thumbnail_url is not null),
  constraint media_items_featured_video check (not is_featured or kind = 'video')
);
create unique index media_items_one_featured_idx on public.media_items ((true)) where is_featured and status = 'published';
create index media_items_published_order_idx on public.media_items (kind, display_order, created_at desc) where status = 'published';
create index media_items_created_by_idx on public.media_items (created_by);

create trigger media_items_set_updated_at before update on public.media_items
  for each row execute function public.tg_set_updated_at();
create trigger media_items_audit after insert or update or delete on public.media_items
  for each row execute function public.tg_audit();

alter table public.media_items enable row level security;
revoke all on public.media_items from anon, authenticated;
grant select on public.media_items to anon, authenticated;
grant insert (kind, title, description, youtube_id, thumbnail_url, link_url, display_order, is_featured, status) on public.media_items to authenticated;
grant update (kind, title, description, youtube_id, thumbnail_url, link_url, display_order, is_featured, status) on public.media_items to authenticated;
grant delete on public.media_items to authenticated;

create policy media_items_select_public on public.media_items
  for select to anon, authenticated
  using (status = 'published' or public.is_platform_admin());
create policy media_items_insert_admin on public.media_items
  for insert to authenticated with check (public.is_platform_admin());
create policy media_items_update_admin on public.media_items
  for update to authenticated using (public.is_platform_admin()) with check (public.is_platform_admin());
create policy media_items_delete_admin on public.media_items
  for delete to authenticated using (public.is_platform_admin());

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('media-thumbs', 'media-thumbs', true, 2097152, array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do nothing;

create policy wk_media_thumbs_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'media-thumbs' and public.is_platform_admin()
              and (storage.foldername(name))[1] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$');
create policy wk_media_thumbs_update on storage.objects for update to authenticated
  using (bucket_id = 'media-thumbs' and public.is_platform_admin())
  with check (bucket_id = 'media-thumbs' and public.is_platform_admin());
create policy wk_media_thumbs_delete on storage.objects for delete to authenticated
  using (bucket_id = 'media-thumbs' and public.is_platform_admin());
create policy wk_media_thumbs_select_admin on storage.objects for select to authenticated
  using (bucket_id = 'media-thumbs' and public.is_platform_admin());
