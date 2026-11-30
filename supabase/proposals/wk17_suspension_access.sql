-- ====================================================================================================
-- PROPOSAL wk17 — suspension removes staff access; platform administrators resolve attendance
-- STATUS: NOT APPLIED. Needs the owner's explicit approval before it is copied into supabase/migrations.
-- Rollback: supabase/proposals/wk17_suspension_access_rollback.sql (restores the previous definitions)
-- Tested locally only (PGlite): supabase/tests/local-pglite/wk17_proposal_tests.mjs
--
-- 1. A SUSPENDED PERSON loses every organization permission (is_org_member / is_org_admin / shares_org_with).
--    They keep their own profile, applications, sign-ups and records.
-- 2. While an ORGANIZATION IS SUSPENDED its staff cannot read applicants, rosters or attendance, send offers, decide
--    applications or record attendance. They keep the organization page, the reason, private details and documents,
--    and may still revoke offers and cancel shifts or sign-ups (these protect volunteers).
-- 3. ATTENDANCE. Existing participation records are never changed or deleted (append-only, enforced by trigger).
--    a. admin_resolve_attendance(): a platform administrator confirms hours that nobody recorded, or reverses a wrong
--       no-show. Nothing is awarded automatically; a reason AND supporting evidence are required every time.
--    b. admin_correct_attendance(): reduces, increases or sets to zero the hours of an existing record by ADDING an entry to
--       attendance_corrections (append-only). Zero means the attendance is reversed. The original stays as it was.
--    c. Totals, records and certificates read participation_effective (original + corrections, zero hidden).
--    When:
--      * a shift that ended BEFORE the current suspension: any time while the organization is suspended;
--      * a shift that touched a suspension: never by staff; by an administrator only after reinstatement;
--      * organization active: within 90 days after the shift ended, or after the reinstatement if a suspension fell between.
--    Never for oneself or one's own organization, never for a cancelled shift, never above the shift length.
--    EXCEPTION TO THE 7-DAY WINDOW: staff keep the 7-day rule in record_attendance(). The longer limits apply to platform
--    administrators only.
-- 4. NOT READY FOR PRODUCTION until the administrator screen and the frontend change in
--    docs/evidence/wk17-attendance-correction-plan-2026-11-30.md exist.
-- PRIVACY: organization staff never read correction reasons or evidence (owner decision 2026-11-30). They see corrected hours.
--    Volunteers read the reasons for their own records only. Evidence is readable by platform administrators only.
-- Two new tables. No existing table or row is changed by this migration.
-- ====================================================================================================

-- ---- 1. suspended person -----------------------------------------------------------------------------------------
create or replace function public.is_org_member(p_org_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.org_members m
    where m.org_id = p_org_id
      and m.user_id = (select auth.uid())
      -- wk17: a suspended person keeps the membership row but not its access.
      and exists (select 1 from public.profiles ap where ap.id = m.user_id and ap.suspended_at is null)
  );
$$;

create or replace function public.is_org_admin(p_org_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.org_members m
    where m.org_id = p_org_id
      and m.user_id = (select auth.uid())
      and m.role = 'org_admin'
      -- wk17: a suspended person keeps the membership row but not its access.
      and exists (select 1 from public.profiles ap where ap.id = m.user_id and ap.suspended_at is null)
  );
$$;

create or replace function public.shares_org_with(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.org_members me
    join public.org_members them on them.org_id = me.org_id
    where me.user_id = (select auth.uid())
      and them.user_id = p_user_id
      -- wk17: not for a suspended caller.
      and exists (select 1 from public.profiles ap where ap.id = me.user_id and ap.suspended_at is null)
  );
$$;

-- ---- 2a. suspension history, read from the append-only audit log ---------------------------------------------------
create function public._org_suspensions(p_org_id uuid)
returns table (from_at timestamptz, to_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  with c as (
    select l.id, l.occurred_at, l.details -> 'status' ->> 'to' as st
    from public.audit_logs l
    where l.entity_type = 'organizations' and l.entity_id = p_org_id and l.action = 'update' and l.details ? 'status'
  )
  select c.occurred_at, (select c2.occurred_at from c c2 where c2.id > c.id order by c2.id limit 1)
  from c where c.st = 'suspended';
$$;
create function public._shift_in_suspension(p_org_id uuid, p_starts timestamptz, p_ends timestamptz)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public._org_suspensions(p_org_id) x
                 where x.from_at < p_ends and coalesce(x.to_at, 'infinity'::timestamptz) > p_starts);
$$;
-- 'ok', or the reason an administrator may not act on this shift now.
create function public._admin_attendance_rule(p_org_id uuid, p_shift_id uuid)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_status public.org_status;
  v_shift  public.shifts%rowtype;
  v_open   timestamptz;
  v_limit  timestamptz;
begin
  select o.status into v_status from public.organizations o where o.id = p_org_id;
  select * into v_shift from public.shifts s where s.id = p_shift_id;
  if v_shift.status = 'cancelled' then
    return 'WK_SHIFT_CANCELLED';
  end if;
  if now() < v_shift.ends_at then
    return 'WK_SHIFT_NOT_ENDED';
  end if;
  if v_status = 'suspended' then
    -- Only shifts that ended before this suspension; without a known start date, nothing.
    select max(x.from_at) into v_open from public._org_suspensions(p_org_id) x where x.to_at is null;
    if v_open is null or v_shift.ends_at > v_open then
      return 'WK_SHIFT_DURING_SUSPENSION';
    end if;
    return 'ok';
  end if;
  if v_status is distinct from 'verified' then
    return 'WK_ORG_NOT_VERIFIED';
  end if;
  -- 90 days after the shift, or after the reinstatement when a suspension fell inside that time.
  select greatest(v_shift.ends_at, max(x.to_at)) + interval '90 days' into v_limit
  from public._org_suspensions(p_org_id) x
  where x.to_at is not null and x.to_at > v_shift.starts_at and x.from_at < v_shift.ends_at + interval '90 days';
  if now() > v_limit then
    return 'WK_ATTENDANCE_WINDOW_CLOSED';
  end if;
  return 'ok';
end;
$$;

-- ---- 2b. corrections (append-only) and corrected hours --------------------------------------------------------------
create table public.attendance_corrections (
  id               uuid primary key default gen_random_uuid(),
  participation_id uuid not null references public.participation_records (id) on delete restrict,
  seq              integer not null check (seq > 0),
  signup_id        uuid not null references public.signups (id) on delete restrict,
  org_id           uuid not null references public.organizations (id) on delete restrict,
  volunteer_id     uuid not null references public.profiles (id) on delete restrict,
  kind             text not null check (kind in ('hours', 'no_show_reversed')),
  hours_before     numeric(5, 2) not null check (hours_before >= 0),
  hours_delta      numeric(5, 2) not null,
  hours_after      numeric(5, 2) not null check (hours_after >= 0 and hours_after <= 24),
  -- What the sign-up said before a no-show was reversed.
  previous_recorded_by uuid references public.profiles (id) on delete restrict,
  previous_recorded_at timestamptz,
  corrected_by     uuid not null references public.profiles (id) on delete restrict,
  created_at       timestamptz not null default now(),
  constraint attendance_corrections_order unique (participation_id, seq),
  constraint attendance_corrections_sum check (hours_after = hours_before + hours_delta),
  constraint attendance_corrections_kind check ((kind = 'hours' and hours_delta <> 0) or (kind = 'no_show_reversed' and hours_delta = 0)),
  constraint attendance_corrections_not_self check (corrected_by <> volunteer_id),
  constraint attendance_corrections_owner unique (id, volunteer_id)
);
create trigger attendance_corrections_append_only
  before update or delete on public.attendance_corrections
  for each row execute function public.tg_block_mutation();
create trigger attendance_corrections_no_truncate
  before truncate on public.attendance_corrections
  for each statement execute function public.tg_block_mutation();
alter table public.attendance_corrections enable row level security;
revoke all on table public.attendance_corrections from public, anon, authenticated;
-- Numbers only, so that everyone who may see the hours sees the corrected ones. The administrator's identity is not readable.
grant select (id, participation_id, seq, signup_id, org_id, volunteer_id, kind, hours_before, hours_delta, hours_after, created_at)
  on public.attendance_corrections to authenticated;

-- Why, and on what evidence. Separate table: ORGANIZATION STAFF READ NOTHING HERE, whatever the organization's status.
--   volunteer: the reason for their own corrections; platform administrator: everything, through admin_attendance_history.
create table public.attendance_correction_notes (
  correction_id uuid primary key,
  volunteer_id  uuid not null,
  reason        text not null check (char_length(btrim(reason)) between 10 and 500),
  evidence      text not null check (char_length(btrim(evidence)) between 10 and 500),
  foreign key (correction_id, volunteer_id) references public.attendance_corrections (id, volunteer_id) on delete restrict
);
create trigger attendance_correction_notes_append_only
  before update or delete on public.attendance_correction_notes
  for each row execute function public.tg_block_mutation();
create trigger attendance_correction_notes_no_truncate
  before truncate on public.attendance_correction_notes
  for each statement execute function public.tg_block_mutation();
alter table public.attendance_correction_notes enable row level security;
revoke all on table public.attendance_correction_notes from public, anon, authenticated;
grant select (correction_id, volunteer_id, reason) on public.attendance_correction_notes to authenticated;
create policy attendance_correction_notes_select on public.attendance_correction_notes
  for select to authenticated
  using (volunteer_id = (select auth.uid()) or public.is_platform_admin());

create view public.participation_effective with (security_invoker = true) as
  select pr.id, pr.signup_id, pr.shift_id, pr.org_id, pr.volunteer_id,
         (pr.hours + coalesce(c.delta, 0))::numeric(5, 2) as hours,
         pr.verified_by, pr.verified_at, pr.note, pr.hours as original_hours, coalesce(c.entries, 0) > 0 as corrected
  from public.participation_records pr
  left join lateral (select sum(ac.hours_delta) as delta, count(*) filter (where ac.kind = 'hours') as entries
                     from public.attendance_corrections ac where ac.participation_id = pr.id) c on true
  where pr.hours + coalesce(c.delta, 0) > 0;
revoke all on table public.participation_effective from public, anon, authenticated;
grant select on table public.participation_effective to authenticated;

create function public._attendance_reversed(p_signup_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.participation_records pr where pr.signup_id = p_signup_id)
     and not exists (select 1 from public.participation_effective pe where pe.signup_id = p_signup_id);
$$;
revoke all on function public._org_suspensions(uuid) from public, anon, authenticated;
revoke all on function public._shift_in_suspension(uuid, timestamptz, timestamptz) from public, anon, authenticated;
revoke all on function public._admin_attendance_rule(uuid, uuid) from public, anon, authenticated;
revoke all on function public._attendance_reversed(uuid) from public, anon, authenticated;

-- ---- 2c. suspended organization -----------------------------------------------------------------------------------
create function public.can_manage_applicants(p_org_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_org_member(p_org_id)
     and exists (select 1 from public.organizations o where o.id = p_org_id and o.status = 'verified');
$$;
revoke all on function public.can_manage_applicants(uuid) from public, anon;
grant execute on function public.can_manage_applicants(uuid) to authenticated;

create or replace function public.org_dashboard(p_org_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_result jsonb;
begin
  if not (public.is_org_member(p_org_id) or public.is_platform_admin()) then
    raise exception 'WK_FORBIDDEN' using errcode = '42501';
  end if;

  with upcoming as (
    select s.id, s.capacity,
           (select count(*) from public.signups g where g.shift_id = s.id and g.status = 'confirmed') as confirmed,
           (select count(*) from public.signups g where g.shift_id = s.id and g.status = 'waitlisted') as waitlisted
    from public.shifts s
    where s.org_id = p_org_id and s.status = 'scheduled' and s.starts_at > now()
  ),
  outcomes as (
    select count(*) filter (where g.status = 'attended' and not public._attendance_reversed(g.id)) as attended,
           count(*) filter (where g.status = 'no_show')  as no_show
    from public.signups g
    where g.org_id = p_org_id
  )
  select jsonb_build_object(
    'opportunities', (
      select jsonb_build_object(
        'draft',     count(*) filter (where op.status = 'draft'),
        'published', count(*) filter (where op.status = 'published'),
        'closed',    count(*) filter (where op.status = 'closed'))
      from public.opportunities op where op.org_id = p_org_id),
    'upcoming_shifts',      (select count(*) from upcoming),
    'upcoming_capacity',    (select coalesce(sum(u.capacity), 0) from upcoming u),
    'upcoming_confirmed',   (select coalesce(sum(u.confirmed), 0) from upcoming u),
    'upcoming_waitlisted',  (select coalesce(sum(u.waitlisted), 0) from upcoming u),
    'fill_rate_pct',        (select case when coalesce(sum(u.capacity), 0) = 0 then 0
                                         else round(100.0 * sum(u.confirmed) / sum(u.capacity), 1) end
                             from upcoming u),
    'verified_hours',       (select coalesce(sum(pr.hours), 0) from public.participation_effective pr
                             where pr.org_id = p_org_id),
    'unique_volunteers',    (select count(distinct pr.volunteer_id) from public.participation_effective pr
                             where pr.org_id = p_org_id),
    'attended',             (select o.attended from outcomes o),
    'no_show',              (select o.no_show from outcomes o),
    'no_show_rate_pct',     (select case when o.attended + o.no_show = 0 then 0
                                         else round(100.0 * o.no_show / (o.attended + o.no_show), 1) end
                             from outcomes o)
  ) into v_result;

  return v_result;
end;
$$;

create or replace function public.my_impact()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'verified_hours', coalesce((select sum(pr.hours) from public.participation_effective pr
                                where pr.volunteer_id = (select auth.uid())), 0),
    'shifts_attended', (select count(*) from public.signups g
                        where g.volunteer_id = (select auth.uid()) and g.status = 'attended'
                          and not public._attendance_reversed(g.id)),
    'upcoming_confirmed', (select count(*) from public.signups g
                           where g.volunteer_id = (select auth.uid()) and g.status = 'confirmed'
                             and lower(g.slot) > now()),
    'waitlisted', (select count(*) from public.signups g
                   where g.volunteer_id = (select auth.uid()) and g.status = 'waitlisted'
                     and lower(g.slot) > now()),
    'organizations_helped', (select count(distinct pr.org_id) from public.participation_effective pr
                             where pr.volunteer_id = (select auth.uid())),
    'hours_by_cause', coalesce((
      select jsonb_agg(jsonb_build_object('cause', x.cause, 'hours', x.hours) order by x.hours desc)
      from (
        select op.cause, sum(pr.hours) as hours
        from public.participation_effective pr
        join public.shifts s on s.id = pr.shift_id
        join public.opportunities op on op.id = s.opportunity_id
        where pr.volunteer_id = (select auth.uid())
        group by op.cause
      ) x), '[]'::jsonb)
  );
$$;

create or replace function public.my_participation()
returns table (
  participation_id uuid, shift_id uuid, shift_title text, starts_at timestamptz, ends_at timestamptz,
  opportunity_id uuid, opportunity_title text, cause public.cause_category, org_id uuid, org_name text,
  hours numeric, verified_at timestamptz, feedback_id uuid, feedback_rating smallint
)
language sql
stable
security definer
set search_path = ''
as $$
  select pr.id, s.id, s.title, s.starts_at, s.ends_at, op.id, op.title, op.cause, o.id, o.name,
         pr.hours, pr.verified_at, f.id, f.rating
  from public.participation_effective pr
  join public.shifts s on s.id = pr.shift_id
  join public.opportunities op on op.id = s.opportunity_id
  join public.organizations o on o.id = pr.org_id
  left join public.feedback f on f.participation_id = pr.id
  where pr.volunteer_id = (select auth.uid())
  order by s.starts_at desc
  limit 500;
$$;

create or replace function public.submit_feedback(p_participation_id uuid, p_rating integer, p_comment text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_pr  public.participation_records%rowtype;
  v_opp uuid;
  v_id  uuid;
begin
  if v_uid is null then
    raise exception 'WK_AUTH_REQUIRED' using errcode = '28000';
  end if;
  perform public._assert_active(v_uid);
  select * into v_pr from public.participation_records pr where pr.id = p_participation_id;
  if not found or v_pr.volunteer_id <> v_uid or public._attendance_reversed(v_pr.signup_id) then
    raise exception 'WK_PARTICIPATION_NOT_FOUND' using errcode = 'P0002';
  end if;
  if p_rating is null or p_rating not between 1 and 5 then
    raise exception 'WK_INVALID_INPUT' using errcode = '22023', detail = 'rating 1-5';
  end if;
  select s.opportunity_id into v_opp from public.shifts s where s.id = v_pr.shift_id;
  begin
    insert into public.feedback (participation_id, volunteer_id, org_id, opportunity_id, rating, comment)
    values (v_pr.id, v_uid, v_pr.org_id, v_opp, p_rating, nullif(left(btrim(p_comment), 1000), ''))
    returning id into v_id;
  exception when unique_violation then
    raise exception 'WK_ALREADY_REVIEWED' using errcode = '23505';
  end;
  perform public._notify_org_admins(v_pr.org_id, 'feedback_new', 'New volunteer feedback',
    p_rating || '/5', '/org/' || v_pr.org_id);
  return v_id;
end;
$$;

create or replace function public.admin_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_platform_admin() then
    raise exception 'WK_FORBIDDEN' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'users', (select count(*) from public.profiles),
    'suspended_users', (select count(*) from public.profiles where suspended_at is not null),
    'organizations_pending', (select count(*) from public.organizations where status = 'pending'),
    'organizations_verified', (select count(*) from public.organizations where status = 'verified'),
    'opportunities_published', (select count(*) from public.opportunities where status = 'published'),
    'applications_active', (select count(*) from public.applications where status in ('submitted', 'under_review', 'selected')),
    'offers_pending', (select count(*) from public.offers where status = 'pending' and expires_at > now()),
    'signups_confirmed', (select count(*) from public.signups where status = 'confirmed'),
    'complaints_open', (select count(*) from public.complaints where status in ('open', 'in_review')),
    'feedback_published', (select count(*) from public.feedback where status = 'published'),
    'verified_hours', coalesce((select sum(hours) from public.participation_effective), 0)
  );
end;
$$;

create or replace function public.platform_stats()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with pub as (
    select op.country_code, op.city
    from public.opportunities op join public.organizations o on o.id = op.org_id
    where op.status = 'published' and o.status = 'verified'
  ), orgs as (
    select o.country_code, o.city from public.organizations o where o.status = 'verified'
  )
  select jsonb_build_object(
    'volunteers', (select count(*) from public.profiles p where p.platform_role = 'volunteer' and p.suspended_at is null),
    'verified_organizations', (select count(*) from orgs),
    'active_opportunities', (select count(*) from pub),
    'completed_events', (select count(distinct pr.shift_id) from public.participation_effective pr),
    'verified_hours', coalesce((select sum(pr.hours) from public.participation_effective pr), 0),
    'countries', (select count(distinct c) from (select country_code as c from pub union select country_code from orgs) x where c is not null),
    'cities', (select count(distinct lower(btrim(c))) from (select city as c from pub union select city from orgs) y where nullif(btrim(c), '') is not null)
  );
$$;

create or replace function public.org_applications(
  p_org_id uuid, p_opportunity_id uuid default null, p_status public.application_status default null,
  p_limit integer default 50, p_offset integer default 0)
returns table (
  application_id uuid, opportunity_id uuid, opportunity_title text, volunteer_id uuid,
  applicant_name text, applicant_country text, applicant_city text, applicant_bio text,
  applicant_skills text[], applicant_interests text[], applicant_languages text[],
  applicant_education text, applicant_experience text, applicant_availability text, applicant_verified_hours numeric,
  status public.application_status, message text, decision_reason text, note text, created_at timestamptz,
  offer_id uuid, offer_status public.offer_status, offer_expires_at timestamptz,
  shift_id uuid, shift_starts_at timestamptz, signup_status public.signup_status, total_count bigint
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.can_manage_applicants(p_org_id) then
    raise exception 'WK_FORBIDDEN' using errcode = '42501';
  end if;
  perform public._expire_offers();
  return query
  select a.id, a.opportunity_id, op.title, a.volunteer_id,
         p.full_name, p.country_code, p.city, p.bio, p.skills, p.interests, p.languages,
         p.education, p.experience, p.availability,
         coalesce((select sum(pr.hours) from public.participation_effective pr where pr.volunteer_id = a.volunteer_id), 0),
         a.status, a.message, a.decision_reason, n.note, a.created_at,
         lo.id, lo.status, lo.expires_at, lo.shift_id, s.starts_at, g.status,
         count(*) over ()
  from public.applications a
  join public.opportunities op on op.id = a.opportunity_id
  join public.profiles p on p.id = a.volunteer_id
  left join public.application_notes n on n.application_id = a.id
  left join lateral (
    select x.* from public.offers x where x.application_id = a.id order by x.created_at desc limit 1
  ) lo on true
  left join public.shifts s on s.id = lo.shift_id
  left join public.signups g on g.id = lo.signup_id
  where a.org_id = p_org_id
    and (p_opportunity_id is null or a.opportunity_id = p_opportunity_id)
    and (p_status is null or a.status = p_status)
  order by a.created_at desc
  limit least(greatest(coalesce(p_limit, 50), 1), 100)
  offset greatest(coalesce(p_offset, 0), 0);
end;
$$;

create or replace function public.get_shift_roster(p_shift_id uuid)
returns table (
  signup_id         uuid,
  volunteer_id      uuid,
  full_name         text,
  skills            text[],
  status            public.signup_status,
  waitlist_position bigint,
  joined_at         timestamptz,
  hours             numeric
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org_id uuid;
begin
  select s.org_id into v_org_id from public.shifts s where s.id = p_shift_id;
  if not found or not (public.can_manage_applicants(v_org_id) or public.is_platform_admin()) then
    raise exception 'WK_SHIFT_NOT_FOUND' using errcode = 'P0002';
  end if;

  return query
  select g.id, g.volunteer_id, p.full_name, p.skills, g.status,
         case when g.status = 'waitlisted'
              then row_number() over (partition by (g.status = 'waitlisted') order by g.queue_seq) end,
         g.created_at,
         pr.hours
  from public.signups g
  join public.profiles p on p.id = g.volunteer_id
  left join public.participation_effective pr on pr.signup_id = g.id
  where g.shift_id = p_shift_id
  order by g.status, g.queue_seq;
end;
$$;

create or replace function public.send_offer(p_application_id uuid, p_shift_id uuid, p_message text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid     uuid := auth.uid();
  v_app     public.applications%rowtype;
  v_shift   public.shifts%rowtype;
  v_title   text;
  v_op_stat text;
  v_offer   public.offers%rowtype;
begin
  if v_uid is null then
    raise exception 'WK_AUTH_REQUIRED' using errcode = '28000';
  end if;
  select * into v_app from public.applications a where a.id = p_application_id for update;
  if not found or not public.is_org_member(v_app.org_id) then
    raise exception 'WK_APPLICATION_NOT_FOUND' using errcode = 'P0002';
  end if;
  -- wk17: not while the organization is suspended.
  if not public.can_manage_applicants(v_app.org_id) then
    raise exception 'WK_ORG_NOT_VERIFIED' using errcode = 'P0001';
  end if;
  if v_app.status not in ('submitted', 'under_review', 'selected', 'expired') then
    raise exception 'WK_INVALID_STATE' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.offers o where o.application_id = v_app.id and o.status in ('pending', 'accepted')) then
    raise exception 'WK_OFFER_EXISTS' using errcode = '23505';
  end if;

  select * into v_shift from public.shifts s where s.id = p_shift_id;
  if not found or v_shift.opportunity_id <> v_app.opportunity_id then
    raise exception 'WK_SHIFT_MISMATCH' using errcode = '23514';
  end if;
  if v_shift.status <> 'scheduled' then
    raise exception 'WK_SHIFT_CANCELLED' using errcode = 'P0001';
  end if;
  if v_shift.starts_at <= now() then
    raise exception 'WK_SHIFT_STARTED' using errcode = 'P0001';
  end if;
  select op.status::text, op.title into v_op_stat, v_title from public.opportunities op where op.id = v_app.opportunity_id;
  if v_op_stat <> 'published' then
    raise exception 'WK_OPPORTUNITY_CLOSED' using errcode = 'P0001';
  end if;

  insert into public.offers (application_id, org_id, shift_id, volunteer_id, expires_at, message, created_by)
  values (v_app.id, v_app.org_id, v_shift.id, v_app.volunteer_id,
          least(now() + interval '72 hours', v_shift.starts_at), nullif(left(btrim(p_message), 1000), ''), v_uid)
  returning * into v_offer;
  update public.applications set status = 'selected', decided_by = v_uid, decided_at = now() where id = v_app.id;

  perform public._notify(v_app.volunteer_id, 'offer_new', 'You have been selected: ' || v_title,
    'Accept or decline your offer before it expires.', '/me/applications');
  return jsonb_build_object('offer_id', v_offer.id, 'expires_at', v_offer.expires_at);
end;
$$;

create or replace function public.review_application(
  p_application_id uuid, p_action text, p_reason text default null, p_note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := auth.uid();
  v_app   public.applications%rowtype;
  v_title text;
begin
  if v_uid is null then
    raise exception 'WK_AUTH_REQUIRED' using errcode = '28000';
  end if;
  select * into v_app from public.applications a where a.id = p_application_id for update;
  if not found or not public.is_org_member(v_app.org_id) then
    raise exception 'WK_APPLICATION_NOT_FOUND' using errcode = 'P0002';
  end if;
  -- wk17: not while the organization is suspended.
  if not public.can_manage_applicants(v_app.org_id) then
    raise exception 'WK_ORG_NOT_VERIFIED' using errcode = 'P0001';
  end if;
  select op.title into v_title from public.opportunities op where op.id = v_app.opportunity_id;

  if p_note is not null then
    insert into public.application_notes (application_id, org_id, note, updated_by)
    values (v_app.id, v_app.org_id, left(btrim(p_note), 2000), v_uid)
    on conflict (application_id) do update set note = excluded.note, updated_by = excluded.updated_by, updated_at = now();
  end if;

  if p_action = 'under_review' then
    if v_app.status <> 'submitted' then
      raise exception 'WK_INVALID_STATE' using errcode = 'P0001';
    end if;
    update public.applications set status = 'under_review', decided_by = v_uid, decided_at = now() where id = v_app.id;
    perform public._notify(v_app.volunteer_id, 'application_review', 'Your application is under review',
      v_title, '/me/applications');
  elsif p_action = 'reject' then
    if v_app.status not in ('submitted', 'under_review', 'selected', 'expired')
       or exists (select 1 from public.offers o where o.application_id = v_app.id and o.status = 'accepted') then
      raise exception 'WK_INVALID_STATE' using errcode = 'P0001';
    end if;
    update public.offers set status = 'revoked', responded_at = now()
     where application_id = v_app.id and status = 'pending';
    update public.applications
       set status = 'rejected', decision_reason = nullif(left(btrim(p_reason), 500), ''), decided_by = v_uid, decided_at = now()
     where id = v_app.id;
    perform public._notify(v_app.volunteer_id, 'application_rejected', 'Application not selected',
      coalesce(v_title, '') || coalesce(': ' || nullif(btrim(p_reason), ''), ''), '/me/applications');
  elsif p_action = 'note' then
    if p_note is null then
      raise exception 'WK_INVALID_INPUT' using errcode = '22023';
    end if;
  else
    raise exception 'WK_INVALID_INPUT' using errcode = '22023', detail = 'unknown action';
  end if;
end;
$$;

create or replace function public.record_attendance(
  p_signup_id uuid,
  p_attended  boolean,
  p_hours     numeric default null,
  p_note      text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid       uuid := auth.uid();
  v_shift_id  uuid;
  v_shift     public.shifts%rowtype;
  v_signup    public.signups%rowtype;
  v_max_hours numeric;
  v_hours     numeric;
begin
  if v_uid is null then
    raise exception 'WK_AUTH_REQUIRED' using errcode = '28000';
  end if;
  if p_attended is null then
    raise exception 'WK_INVALID_INPUT' using errcode = '22023', detail = 'attended flag is required';
  end if;

  select g.shift_id into v_shift_id from public.signups g where g.id = p_signup_id;
  if not found then
    raise exception 'WK_SIGNUP_NOT_FOUND' using errcode = 'P0002';
  end if;

  select * into v_shift from public.shifts s where s.id = v_shift_id for update;
  select * into v_signup from public.signups g where g.id = p_signup_id for update;

  if not public.is_org_member(v_signup.org_id) then
    raise exception 'WK_SIGNUP_NOT_FOUND' using errcode = 'P0002';
  end if;
  -- wk17: not while the organization is suspended.
  if not public.can_manage_applicants(v_signup.org_id) then
    raise exception 'WK_ORG_NOT_VERIFIED' using errcode = 'P0001';
  end if;
  if v_signup.volunteer_id = v_uid then
    raise exception 'WK_SELF_VERIFICATION' using errcode = '42501';
  end if;
  if v_signup.status in ('attended', 'no_show') then
    raise exception 'WK_ALREADY_RECORDED' using errcode = '23505', detail = v_signup.status::text;
  end if;
  if v_signup.status <> 'confirmed' then
    raise exception 'WK_INVALID_STATE' using errcode = 'P0001', detail = v_signup.status::text;
  end if;
  if v_shift.status = 'cancelled' then
    raise exception 'WK_SHIFT_CANCELLED' using errcode = 'P0001';
  end if;
  if now() < v_shift.starts_at then
    raise exception 'WK_SHIFT_NOT_STARTED' using errcode = 'P0001';
  end if;
  -- wk17: a shift that touched a suspension is reviewed by a platform administrator after reinstatement.
  if public._shift_in_suspension(v_signup.org_id, v_shift.starts_at, v_shift.ends_at) then
    raise exception 'WK_SHIFT_DURING_SUSPENSION' using errcode = 'P0001';
  end if;
  if now() > v_shift.ends_at + interval '7 days' then
    raise exception 'WK_ATTENDANCE_WINDOW_CLOSED' using errcode = 'P0001';
  end if;

  if p_attended then
    v_max_hours := round(extract(epoch from (v_shift.ends_at - v_shift.starts_at)) / 3600.0, 2);
    v_hours := coalesce(p_hours, v_max_hours);
    if v_hours <= 0 or v_hours > v_max_hours then
      raise exception 'WK_INVALID_HOURS' using errcode = '22023',
        detail = format('hours must be > 0 and <= %s', v_max_hours);
    end if;
  end if;

  update public.signups
     set status = case when p_attended then 'attended'::public.signup_status
                       else 'no_show'::public.signup_status end,
         attendance_recorded_at = now(),
         attendance_recorded_by = v_uid
   where id = p_signup_id;

  if p_attended then
    insert into public.participation_records (signup_id, shift_id, org_id, volunteer_id, hours, verified_by, note)
    values (p_signup_id, v_shift.id, v_signup.org_id, v_signup.volunteer_id, v_hours, v_uid,
            left(nullif(btrim(p_note), ''), 500));
  end if;

  return jsonb_build_object('signup_id', p_signup_id,
                            'status', case when p_attended then 'attended' else 'no_show' end,
                            'hours', case when p_attended then v_hours end);
end;
$$;

create or replace function public.update_shift_capacity(p_shift_id uuid, p_capacity integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid       uuid := auth.uid();
  v_shift     public.shifts%rowtype;
  v_confirmed integer;
  v_promoted  uuid[] := '{}';
begin
  if v_uid is null then
    raise exception 'WK_AUTH_REQUIRED' using errcode = '28000';
  end if;
  if p_capacity is null or p_capacity not between 1 and 500 then
    raise exception 'WK_INVALID_INPUT' using errcode = '22023', detail = 'capacity must be 1..500';
  end if;

  select * into v_shift from public.shifts s where s.id = p_shift_id for update;
  if not found or not public.is_org_member(v_shift.org_id) then
    raise exception 'WK_SHIFT_NOT_FOUND' using errcode = 'P0002';
  end if;
  if v_shift.status = 'cancelled' then
    raise exception 'WK_SHIFT_CANCELLED' using errcode = 'P0001';
  end if;
  if v_shift.starts_at <= now() then
    raise exception 'WK_SHIFT_STARTED' using errcode = 'P0001';
  end if;

  select count(*) into v_confirmed
  from public.signups g
  where g.shift_id = p_shift_id and g.status = 'confirmed';

  if p_capacity < v_confirmed then
    raise exception 'WK_CAPACITY_BELOW_CONFIRMED' using errcode = 'P0001',
      detail = format('confirmed=%s requested=%s', v_confirmed, p_capacity);
  end if;

  update public.shifts set capacity = p_capacity where id = p_shift_id;

  if p_capacity > v_shift.capacity then
    v_promoted := public._promote_waitlist(p_shift_id);
  end if;

  return jsonb_build_object('shift_id', p_shift_id, 'capacity', p_capacity,
                            'confirmed', v_confirmed + coalesce(array_length(v_promoted, 1), 0),
                            'promoted_signup_ids', to_jsonb(v_promoted));
end;
$$;

create or replace function public.cancel_shift(p_shift_id uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid       uuid := auth.uid();
  v_shift     public.shifts%rowtype;
  v_cancelled integer;
begin
  if v_uid is null then
    raise exception 'WK_AUTH_REQUIRED' using errcode = '28000';
  end if;
  if nullif(btrim(p_reason), '') is null then
    raise exception 'WK_REASON_REQUIRED' using errcode = '22023';
  end if;

  select * into v_shift from public.shifts s where s.id = p_shift_id for update;
  if not found or not public.is_org_member(v_shift.org_id) then
    raise exception 'WK_SHIFT_NOT_FOUND' using errcode = 'P0002';
  end if;
  if v_shift.status = 'cancelled' then
    return jsonb_build_object('shift_id', p_shift_id, 'status', 'cancelled', 'replayed', true);
  end if;
  if v_shift.starts_at <= now() then
    raise exception 'WK_SHIFT_STARTED' using errcode = 'P0001';
  end if;

  update public.shifts
     set status = 'cancelled', cancelled_reason = left(btrim(p_reason), 500)
   where id = p_shift_id;

  update public.signups
     set status = 'cancelled', cancelled_at = now(), cancelled_by = v_uid,
         cancel_reason = left('Shift cancelled: ' || btrim(p_reason), 500)
   where shift_id = p_shift_id and status in ('confirmed', 'waitlisted');
  get diagnostics v_cancelled = row_count;

  return jsonb_build_object('shift_id', p_shift_id, 'status', 'cancelled',
                            'replayed', false, 'cancelled_signups', v_cancelled);
end;
$$;

create or replace function public.cancel_signup(p_signup_id uuid, p_reason text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid      uuid := auth.uid();
  v_shift_id uuid;
  v_shift    public.shifts%rowtype;
  v_signup   public.signups%rowtype;
  v_is_staff boolean;
  v_promoted uuid[] := '{}';
begin
  if v_uid is null then
    raise exception 'WK_AUTH_REQUIRED' using errcode = '28000';
  end if;

  select g.shift_id into v_shift_id from public.signups g where g.id = p_signup_id;
  if not found then
    raise exception 'WK_SIGNUP_NOT_FOUND' using errcode = 'P0002';
  end if;

  -- Lock order: shift, then signup.
  select * into v_shift from public.shifts s where s.id = v_shift_id for update;
  select * into v_signup from public.signups g where g.id = p_signup_id for update;

  v_is_staff := public.is_org_member(v_signup.org_id);
  if v_signup.volunteer_id <> v_uid and not v_is_staff then
    -- Same error as "not found": do not reveal other people's signups.
    raise exception 'WK_SIGNUP_NOT_FOUND' using errcode = 'P0002';
  end if;

  if v_signup.status = 'cancelled' then
    return jsonb_build_object('signup_id', v_signup.id, 'status', 'cancelled',
                              'replayed', true, 'promoted_signup_ids', '[]'::jsonb);
  end if;
  if v_signup.status not in ('confirmed', 'waitlisted') then
    raise exception 'WK_INVALID_STATE' using errcode = 'P0001', detail = v_signup.status::text;
  end if;
  if v_shift.starts_at <= now() then
    raise exception 'WK_SHIFT_STARTED' using errcode = 'P0001';
  end if;
  if v_signup.volunteer_id <> v_uid and nullif(btrim(p_reason), '') is null then
    raise exception 'WK_REASON_REQUIRED' using errcode = '22023';
  end if;

  update public.signups
     set status = 'cancelled',
         cancelled_at = now(),
         cancelled_by = v_uid,
         cancel_reason = left(nullif(btrim(p_reason), ''), 500)
   where id = p_signup_id;

  if v_signup.status = 'confirmed' then
    v_promoted := public._promote_waitlist(v_shift.id);
  end if;

  return jsonb_build_object('signup_id', v_signup.id, 'status', 'cancelled',
                            'replayed', false, 'promoted_signup_ids', to_jsonb(v_promoted));
end;
$$;

alter policy applications_select on public.applications
  using (volunteer_id = (select auth.uid()) or public.can_manage_applicants(org_id) or public.is_platform_admin());
alter policy application_notes_select on public.application_notes
  using (public.can_manage_applicants(org_id));
alter policy offers_select on public.offers
  using (volunteer_id = (select auth.uid()) or public.can_manage_applicants(org_id) or public.is_platform_admin());
alter policy signups_select on public.signups
  using (volunteer_id = (select auth.uid()) or public.can_manage_applicants(org_id) or public.is_platform_admin());
alter policy participation_select on public.participation_records
  using (volunteer_id = (select auth.uid()) or public.can_manage_applicants(org_id) or public.is_platform_admin());
alter policy audit_logs_select on public.audit_logs
  using (public.is_platform_admin()
    or (org_id is not null and public.is_org_admin(org_id)
        and (entity_type not in ('applications', 'offers', 'signups', 'participation_records')
             or public.can_manage_applicants(org_id))));

create policy attendance_corrections_select on public.attendance_corrections
  for select to authenticated
  using (volunteer_id = (select auth.uid()) or public.can_manage_applicants(org_id) or public.is_platform_admin());

-- ---- 3. platform administrators -------------------------------------------------------------------------------------
-- Shared checks. Returns the locked sign-up (shift, then sign-up, then organization: same order as record_attendance).
create function public._admin_attendance_begin(p_signup_id uuid, p_reason text, p_evidence text)
returns public.signups
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := auth.uid();
  v_signup public.signups%rowtype;
  v_rule   text;
begin
  if v_uid is null then
    raise exception 'WK_AUTH_REQUIRED' using errcode = '28000';
  end if;
  if not public.is_platform_admin() then
    raise exception 'WK_FORBIDDEN' using errcode = '42501';
  end if;
  if coalesce(char_length(btrim(p_reason)), 0) not between 10 and 500 then
    raise exception 'WK_REASON_REQUIRED' using errcode = '22023';
  end if;
  if coalesce(char_length(btrim(p_evidence)), 0) not between 10 and 500 then
    raise exception 'WK_EVIDENCE_REQUIRED' using errcode = '22023';
  end if;
  perform 1 from public.shifts s where s.id = (select g.shift_id from public.signups g where g.id = p_signup_id) for update;
  select * into v_signup from public.signups g where g.id = p_signup_id for update;
  if v_signup.id is null then
    raise exception 'WK_SIGNUP_NOT_FOUND' using errcode = 'P0002';
  end if;
  -- Holds off a concurrent suspension or reinstatement (review_organization locks this row).
  perform 1 from public.organizations o where o.id = v_signup.org_id for share;
  if v_signup.volunteer_id = v_uid then
    raise exception 'WK_SELF_VERIFICATION' using errcode = '42501';
  end if;
  if exists (select 1 from public.org_members m where m.org_id = v_signup.org_id and m.user_id = v_uid) then
    raise exception 'WK_CONFLICT_OF_INTEREST' using errcode = '42501';
  end if;
  v_rule := public._admin_attendance_rule(v_signup.org_id, v_signup.shift_id);
  if v_rule <> 'ok' then
    raise exception '%', v_rule using errcode = 'P0001';
  end if;
  return v_signup;
end;
$$;
revoke all on function public._admin_attendance_begin(uuid, text, text) from public, anon, authenticated;

create function public._shift_hours(p_shift_id uuid)
returns numeric
language sql
stable
security definer
set search_path = ''
as $$
  select round(extract(epoch from (s.ends_at - s.starts_at)) / 3600.0, 2) from public.shifts s where s.id = p_shift_id;
$$;
revoke all on function public._shift_hours(uuid) from public, anon, authenticated;

-- 3a. Hours nobody recorded, or a wrong no-show.
create function public.admin_resolve_attendance(
  p_signup_id uuid, p_attended boolean, p_hours numeric, p_reason text, p_evidence text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := auth.uid();
  v_signup public.signups%rowtype;
  v_max    numeric;
  v_hours  numeric;
  v_pid    uuid;
  v_cid    uuid;
begin
  v_signup := public._admin_attendance_begin(p_signup_id, p_reason, p_evidence);
  if p_attended is null then
    raise exception 'WK_INVALID_INPUT' using errcode = '22023', detail = 'attended flag is required';
  end if;
  -- A recorded attendance is never overwritten: use admin_correct_attendance.
  if v_signup.status = 'attended' or (v_signup.status = 'no_show' and not p_attended) then
    raise exception 'WK_ALREADY_RECORDED' using errcode = '23505', detail = v_signup.status::text;
  end if;
  if v_signup.status not in ('confirmed', 'no_show') then
    raise exception 'WK_INVALID_STATE' using errcode = 'P0001', detail = v_signup.status::text;
  end if;
  if p_attended then
    v_max := public._shift_hours(v_signup.shift_id);
    -- Nothing is assumed: the administrator states the hours.
    if p_hours is null or p_hours <= 0 or p_hours > v_max then
      raise exception 'WK_INVALID_HOURS' using errcode = '22023', detail = format('hours must be > 0 and <= %s', v_max);
    end if;
    v_hours := p_hours;
  end if;

  update public.signups
     set status = case when p_attended then 'attended'::public.signup_status else 'no_show'::public.signup_status end,
         attendance_recorded_at = now(),
         attendance_recorded_by = v_uid
   where id = p_signup_id;
  if p_attended then
    insert into public.participation_records (signup_id, shift_id, org_id, volunteer_id, hours, verified_by, note)
    values (p_signup_id, v_signup.shift_id, v_signup.org_id, v_signup.volunteer_id, v_hours, v_uid,
            'Confirmed by a Worldkin platform administrator.')
    returning id into v_pid;
    if v_signup.status = 'no_show' then
      insert into public.attendance_corrections (participation_id, seq, signup_id, org_id, volunteer_id, kind, hours_before,
        hours_delta, hours_after, previous_recorded_by, previous_recorded_at, corrected_by)
      values (v_pid, 1, p_signup_id, v_signup.org_id, v_signup.volunteer_id, 'no_show_reversed', v_hours, 0, v_hours,
        v_signup.attendance_recorded_by, v_signup.attendance_recorded_at, v_uid)
      returning id into v_cid;
      insert into public.attendance_correction_notes (correction_id, volunteer_id, reason, evidence)
      values (v_cid, v_signup.volunteer_id, btrim(p_reason), btrim(p_evidence));
    end if;
  end if;
  -- org_id null: readable by platform administrators only (same as admin_set_suspension).
  insert into public.audit_logs (actor_id, org_id, action, entity_type, entity_id, details)
  values (v_uid, null, 'resolve_attendance', 'signups', p_signup_id,
          jsonb_build_object('from', v_signup.status, 'attended', p_attended, 'hours', v_hours,
                             'reason', btrim(p_reason), 'evidence', btrim(p_evidence)));
  return jsonb_build_object('signup_id', p_signup_id, 'participation_id', v_pid,
                            'status', case when p_attended then 'attended' else 'no_show' end, 'hours', v_hours);
end;
$$;

-- 3b. Compensating correction: the original record stays; an entry is added.
create function public.admin_correct_attendance(
  p_participation_id uuid, p_expected_hours numeric, p_new_hours numeric, p_reason text, p_evidence text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := auth.uid();
  v_signup public.signups%rowtype;
  v_pr     public.participation_records%rowtype;
  v_now    numeric;
  v_seq    integer;
  v_max    numeric;
  v_id     uuid;
begin
  v_signup := public._admin_attendance_begin(
    (select pr.signup_id from public.participation_records pr where pr.id = p_participation_id), p_reason, p_evidence);
  select * into v_pr from public.participation_records pr where pr.id = p_participation_id;
  v_max := public._shift_hours(v_signup.shift_id);
  if p_new_hours is null or p_new_hours < 0 or p_new_hours > v_max or p_new_hours <> round(p_new_hours, 2) then
    raise exception 'WK_INVALID_HOURS' using errcode = '22023', detail = format('hours must be between 0 and %s', v_max);
  end if;
  select v_pr.hours + coalesce(sum(ac.hours_delta), 0), coalesce(max(ac.seq), 0) + 1 into v_now, v_seq
  from public.attendance_corrections ac where ac.participation_id = p_participation_id;
  -- The administrator must have seen the current value (two administrators, a stale page, a double submit).
  if p_expected_hours is distinct from v_now then
    raise exception 'WK_CORRECTION_CONFLICT' using errcode = '40001', detail = 'the hours changed since they were loaded';
  end if;
  if p_new_hours = v_now then
    raise exception 'WK_INVALID_INPUT' using errcode = '22023', detail = 'no change';
  end if;
  insert into public.attendance_corrections (participation_id, seq, signup_id, org_id, volunteer_id, kind, hours_before,
    hours_delta, hours_after, corrected_by)
  values (v_pr.id, v_seq, v_pr.signup_id, v_pr.org_id, v_pr.volunteer_id, 'hours', v_now, p_new_hours - v_now, p_new_hours, v_uid)
  returning id into v_id;
  insert into public.attendance_correction_notes (correction_id, volunteer_id, reason, evidence)
  values (v_id, v_pr.volunteer_id, btrim(p_reason), btrim(p_evidence));
  insert into public.audit_logs (actor_id, org_id, action, entity_type, entity_id, details)
  values (v_uid, null, 'correct_attendance', 'attendance_corrections', v_id,
          jsonb_build_object('participation_id', v_pr.id, 'original', v_pr.hours, 'from', v_now, 'to', p_new_hours,
                             'reason', btrim(p_reason), 'evidence', btrim(p_evidence)));
  perform public._notify(v_pr.volunteer_id, 'hours_corrected', 'Your verified hours were corrected',
    format('From %s to %s hours. Reason: %s', v_now, p_new_hours, left(btrim(p_reason), 300)), '/me/record');
  return jsonb_build_object('correction_id', v_id, 'hours_before', v_now, 'hours_after', p_new_hours);
end;
$$;

-- 3c. What an administrator needs to see. Reads only.
create function public.admin_attendance_queue(p_org_id uuid, p_limit integer default 50, p_offset integer default 0)
returns table (signup_id uuid, shift_id uuid, shift_title text, starts_at timestamptz, ends_at timestamptz, volunteer_id uuid,
  volunteer_name text, status public.signup_status, during_suspension boolean, rule text, total_count bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_platform_admin() then
    raise exception 'WK_FORBIDDEN' using errcode = '42501';
  end if;
  return query
  select g.id, s.id, s.title, s.starts_at, s.ends_at, g.volunteer_id, p.full_name, g.status,
         public._shift_in_suspension(p_org_id, s.starts_at, s.ends_at), public._admin_attendance_rule(p_org_id, s.id),
         count(*) over ()
  from public.signups g
  join public.shifts s on s.id = g.shift_id
  join public.profiles p on p.id = g.volunteer_id
  where g.org_id = p_org_id and g.status in ('confirmed', 'no_show') and s.status <> 'cancelled' and s.ends_at <= now()
  order by s.ends_at desc, g.id
  limit least(greatest(coalesce(p_limit, 50), 1), 100) offset greatest(coalesce(p_offset, 0), 0);
end;
$$;
-- Recorded attendance with the original and the corrected hours (reversed ones included).
create function public.admin_attendance_records(p_org_id uuid, p_limit integer default 50, p_offset integer default 0)
returns table (signup_id uuid, participation_id uuid, shift_id uuid, shift_title text, starts_at timestamptz, ends_at timestamptz,
  volunteer_id uuid, volunteer_name text, original_hours numeric, current_hours numeric, corrections bigint,
  during_suspension boolean, rule text, total_count bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_platform_admin() then
    raise exception 'WK_FORBIDDEN' using errcode = '42501';
  end if;
  return query
  select pr.signup_id, pr.id, s.id, s.title, s.starts_at, s.ends_at, pr.volunteer_id, p.full_name, pr.hours,
         pr.hours + coalesce(c.delta, 0), coalesce(c.entries, 0),
         public._shift_in_suspension(p_org_id, s.starts_at, s.ends_at), public._admin_attendance_rule(p_org_id, s.id),
         count(*) over ()
  from public.participation_records pr
  join public.shifts s on s.id = pr.shift_id
  join public.profiles p on p.id = pr.volunteer_id
  left join lateral (select sum(ac.hours_delta) as delta, count(*) as entries
                     from public.attendance_corrections ac where ac.participation_id = pr.id) c on true
  where pr.org_id = p_org_id
  order by s.ends_at desc, pr.id
  limit least(greatest(coalesce(p_limit, 50), 1), 100) offset greatest(coalesce(p_offset, 0), 0);
end;
$$;
create function public.admin_attendance_history(p_signup_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_platform_admin() then
    raise exception 'WK_FORBIDDEN' using errcode = '42501';
  end if;
  return (select jsonb_build_object(
    'signup', jsonb_build_object('id', g.id, 'status', g.status, 'recorded_at', g.attendance_recorded_at, 'recorded_by', g.attendance_recorded_by),
    'shift_hours', public._shift_hours(g.shift_id), 'rule', public._admin_attendance_rule(g.org_id, g.shift_id),
    'record', (select jsonb_build_object('id', pr.id, 'original_hours', pr.hours, 'verified_by', pr.verified_by, 'verified_at', pr.verified_at,
                 'current_hours', pr.hours + coalesce((select sum(ac.hours_delta) from public.attendance_corrections ac where ac.participation_id = pr.id), 0))
               from public.participation_records pr where pr.signup_id = g.id),
    'corrections', coalesce((select jsonb_agg(to_jsonb(ac) || jsonb_build_object('reason', cn.reason, 'evidence', cn.evidence) order by ac.seq)
                              from public.attendance_corrections ac join public.attendance_correction_notes cn on cn.correction_id = ac.id
                              where ac.signup_id = g.id), '[]'::jsonb))
    from public.signups g where g.id = p_signup_id);
end;
$$;
revoke all on function public.admin_resolve_attendance(uuid, boolean, numeric, text, text) from public, anon;
revoke all on function public.admin_correct_attendance(uuid, numeric, numeric, text, text) from public, anon;
revoke all on function public.admin_attendance_queue(uuid, integer, integer) from public, anon;
revoke all on function public.admin_attendance_records(uuid, integer, integer) from public, anon;
revoke all on function public.admin_attendance_history(uuid) from public, anon;
grant execute on function public.admin_resolve_attendance(uuid, boolean, numeric, text, text) to authenticated;
grant execute on function public.admin_correct_attendance(uuid, numeric, numeric, text, text) to authenticated;
grant execute on function public.admin_attendance_queue(uuid, integer, integer) to authenticated;
grant execute on function public.admin_attendance_records(uuid, integer, integer) to authenticated;
grant execute on function public.admin_attendance_history(uuid) to authenticated;
