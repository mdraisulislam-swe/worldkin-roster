-- =====================================================================================================
-- PROPOSAL wk32 — volunteer location sharing sessions (Map redesign, PDF p.6–7)
-- STATUS: NOT APPLIED. Needs the owner's explicit approval before it is copied into supabase/migrations.
-- Rollback: supabase/proposals/wk32_location_sharing_rollback.sql
-- Tested locally only (PGlite): supabase/tests/local-pglite/wk32_proposal_tests.mjs. Real Supabase checks still needed.
--
-- Privacy rules enforced here, not in the UI:
--  * a share exists only after the volunteer starts it — no default rows, no background collection;
--  * every share ends: expires_at ≤ started_at + 24 h; stopping, expiry or revocation clears all coordinates;
--  * the public sees areas only (0.05° ≈ 5 km), counted per area with at least 5 volunteers — never a point or a person;
--  * an exact position exists only for audience 'shift' while sharing is active, and is readable only by members of the
--    organization running that shift, only around the shift time, and only for a volunteer with a confirmed signup;
--  * no direct writes; the owner can read their own row; everyone else reads through the functions below.
-- =====================================================================================================

create type public.location_audience as enum ('area', 'applied_orgs', 'shift');
create type public.location_share_status as enum ('active', 'paused', 'stopped');

create table public.location_shares (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles (id) on delete cascade,
  audience    public.location_audience not null,
  shift_id    uuid references public.shifts (id) on delete cascade,
  status      public.location_share_status not null default 'active',
  area_lat    numeric(6,2) check (area_lat between -90 and 90 and (area_lat * 20) = round(area_lat * 20)),
  area_lng    numeric(6,2) check (area_lng between -180 and 180 and (area_lng * 20) = round(area_lng * 20)),
  exact_lat   double precision check (exact_lat between -90 and 90),
  exact_lng   double precision check (exact_lng between -180 and 180),
  accuracy_m  integer check (accuracy_m between 0 and 5000),
  started_at  timestamptz not null default now(),
  expires_at  timestamptz not null,
  updated_at  timestamptz not null default now(),
  check (expires_at > started_at and expires_at <= started_at + interval '24 hours'),
  check ((audience = 'shift') = (shift_id is not null)),
  check (audience = 'shift' or (exact_lat is null and exact_lng is null)),
  check (status = 'active' or (exact_lat is null and exact_lng is null)),
  check (status <> 'stopped' or (area_lat is null and area_lng is null))
);
create unique index location_shares_one_live on public.location_shares (user_id) where status <> 'stopped';
create index location_shares_area on public.location_shares (area_lat, area_lng) where status = 'active' and audience = 'area';
create index location_shares_shift on public.location_shares (shift_id) where status = 'active';
create index location_shares_expiry on public.location_shares (expires_at) where status <> 'stopped';

alter table public.location_shares enable row level security;
revoke all on public.location_shares from anon, authenticated;
grant select on public.location_shares to authenticated;
create policy location_shares_owner_select on public.location_shares for select to authenticated using (user_id = (select auth.uid()));

-- Start (or replace) the caller's share. Hours must be 1, 4, 8 or 24.
create or replace function public.start_location_share(p_audience public.location_audience, p_hours integer, p_lat double precision, p_lng double precision,
                                                       p_accuracy_m integer default null, p_shift_id uuid default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_id uuid;
begin
  if v_uid is null then raise exception 'not signed in' using errcode = '42501'; end if;
  if p_hours not in (1, 4, 8, 24) then raise exception 'invalid duration' using errcode = '22023'; end if;
  if p_lat is null or p_lng is null or p_lat not between -90 and 90 or p_lng not between -180 and 180 then raise exception 'invalid position' using errcode = '22023'; end if;
  if (p_audience = 'shift') <> (p_shift_id is not null) then raise exception 'a shift share needs a shift' using errcode = '22023'; end if;
  if p_audience = 'shift' and not exists (
    select 1 from public.signups s join public.shifts sh on sh.id = s.shift_id
    where s.shift_id = p_shift_id and s.volunteer_id = v_uid and s.status = 'confirmed' and sh.ends_at > now()
  ) then raise exception 'no confirmed upcoming signup for this shift' using errcode = '42501'; end if;
  update public.location_shares set status = 'stopped', area_lat = null, area_lng = null, exact_lat = null, exact_lng = null, updated_at = now()
    where user_id = v_uid and status <> 'stopped';
  insert into public.location_shares (user_id, audience, shift_id, area_lat, area_lng, exact_lat, exact_lng, accuracy_m, expires_at)
  values (v_uid, p_audience, p_shift_id, round((p_lat * 20)::numeric) / 20, round((p_lng * 20)::numeric) / 20,
          case when p_audience = 'shift' then p_lat end, case when p_audience = 'shift' then p_lng end,
          case when p_audience = 'shift' then p_accuracy_m end, now() + make_interval(hours => p_hours))
  returning id into v_id;
  return v_id;
end $$;

-- Update the position of the caller's active share (only while it has not expired).
create or replace function public.update_location_share(p_lat double precision, p_lng double precision, p_accuracy_m integer default null)
returns void language sql security definer set search_path = '' as $$
  update public.location_shares set
    area_lat = round((p_lat * 20)::numeric) / 20, area_lng = round((p_lng * 20)::numeric) / 20,
    exact_lat = case when audience = 'shift' then p_lat end, exact_lng = case when audience = 'shift' then p_lng end,
    accuracy_m = case when audience = 'shift' then p_accuracy_m end, updated_at = now()
  where user_id = auth.uid() and status = 'active' and expires_at > now()
    and p_lat between -90 and 90 and p_lng between -180 and 180;
$$;

-- Pause hides the share and drops the exact point; resume needs a fresh position via update_location_share.
create or replace function public.set_location_share_status(p_status public.location_share_status)
returns void language sql security definer set search_path = '' as $$
  update public.location_shares set status = p_status, exact_lat = null, exact_lng = null, accuracy_m = null,
    area_lat = case when p_status = 'stopped' then null else area_lat end, area_lng = case when p_status = 'stopped' then null else area_lng end,
    updated_at = now()
  where user_id = auth.uid() and status <> 'stopped' and (p_status <> 'active' or (status = 'paused' and expires_at > now()));
$$;

-- Public availability: areas with at least 5 volunteers sharing an approximate area. No ids, no names, no points.
create or replace function public.location_availability_areas()
returns table (area_lat numeric, area_lng numeric, volunteers integer) language sql stable security definer set search_path = '' as $$
  select area_lat, area_lng, count(*)::integer from public.location_shares
  where status = 'active' and audience = 'area' and expires_at > now() and area_lat is not null
  group by area_lat, area_lng having count(*) >= 5;
$$;

-- Organizations: approximate areas of their own applicants who chose 'applied_orgs'.
create or replace function public.applicant_location_areas(p_org_id uuid)
returns table (area_lat numeric, area_lng numeric, volunteers integer) language sql stable security definer set search_path = '' as $$
  select ls.area_lat, ls.area_lng, count(distinct ls.user_id)::integer
  from public.location_shares ls join public.applications a on a.volunteer_id = ls.user_id and a.org_id = p_org_id
  where public.is_org_member(p_org_id) and ls.status = 'active' and ls.audience = 'applied_orgs' and ls.expires_at > now()
    and a.status in ('submitted', 'under_review', 'selected') and ls.area_lat is not null
  group by ls.area_lat, ls.area_lng;
$$;

-- Organizations: exact positions for their own shift, from one hour before it starts until it ends.
create or replace function public.shift_live_locations(p_shift_id uuid)
returns table (volunteer_id uuid, exact_lat double precision, exact_lng double precision, accuracy_m integer, updated_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select ls.user_id, ls.exact_lat, ls.exact_lng, ls.accuracy_m, ls.updated_at
  from public.location_shares ls
  join public.shifts sh on sh.id = ls.shift_id
  join public.signups s on s.shift_id = sh.id and s.volunteer_id = ls.user_id and s.status = 'confirmed'
  where ls.shift_id = p_shift_id and public.is_org_member(sh.org_id)
    and now() between sh.starts_at - interval '1 hour' and sh.ends_at
    and ls.status = 'active' and ls.audience = 'shift' and ls.expires_at > now();
$$;

-- Clears expired shares. Schedule every 5 minutes (pg_cron) — reads above already ignore expired rows.
create or replace function public.purge_expired_location_shares()
returns integer language sql security definer set search_path = '' as $$
  with done as (
    update public.location_shares set status = 'stopped', area_lat = null, area_lng = null, exact_lat = null, exact_lng = null, accuracy_m = null, updated_at = now()
    where status <> 'stopped' and expires_at <= now() returning 1)
  select count(*)::integer from done;
$$;

revoke all on function public.start_location_share(public.location_audience, integer, double precision, double precision, integer, uuid),
  public.update_location_share(double precision, double precision, integer), public.set_location_share_status(public.location_share_status),
  public.location_availability_areas(), public.applicant_location_areas(uuid), public.shift_live_locations(uuid),
  public.purge_expired_location_shares() from public, anon, authenticated;
grant execute on function public.start_location_share(public.location_audience, integer, double precision, double precision, integer, uuid),
  public.update_location_share(double precision, double precision, integer), public.set_location_share_status(public.location_share_status),
  public.applicant_location_areas(uuid), public.shift_live_locations(uuid) to authenticated;
grant execute on function public.location_availability_areas() to anon, authenticated;
-- purge_expired_location_shares: service role / pg_cron only.
