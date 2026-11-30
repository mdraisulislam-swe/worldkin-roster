-- ====================================================================================================
-- ROLLBACK for wk17 (suspension access). NOT APPLIED. Restores the definitions from wk02 / wk04 / wk06.
-- Records confirmed by administrators are KEPT: no participation record is changed or deleted.
-- It REFUSES to run once a correction exists, because restoring the old totals would silently undo it and dropping the table
-- would destroy history. The owner must then decide (for example, keep the table and the view, and roll back the rest).
-- ====================================================================================================

do $$
begin
  if exists (select 1 from public.attendance_corrections) then
    raise exception 'WK17_ROLLBACK_BLOCKED: attendance corrections exist';
  end if;
end;
$$;

alter policy applications_select on public.applications
  using (volunteer_id = (select auth.uid()) or public.is_org_member(org_id) or public.is_platform_admin());
alter policy application_notes_select on public.application_notes
  using (public.is_org_member(org_id));
alter policy offers_select on public.offers
  using (volunteer_id = (select auth.uid()) or public.is_org_member(org_id) or public.is_platform_admin());
alter policy signups_select on public.signups
  using (volunteer_id = (select auth.uid()) or public.is_org_member(org_id) or public.is_platform_admin());
alter policy participation_select on public.participation_records
  using (volunteer_id = (select auth.uid()) or public.is_org_member(org_id) or public.is_platform_admin());
alter policy audit_logs_select on public.audit_logs
  using (public.is_platform_admin()
    or (org_id is not null and public.is_org_admin(org_id)));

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
  );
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

  if not exists (
    select 1 from public.org_members m where m.org_id = v_signup.org_id and m.user_id = v_uid
  ) then
    raise exception 'WK_SIGNUP_NOT_FOUND' using errcode = 'P0002';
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
  if not found or not exists (
    select 1 from public.org_members m where m.org_id = v_shift.org_id and m.user_id = v_uid
  ) then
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
  if not found or not exists (
    select 1 from public.org_members m where m.org_id = v_shift.org_id and m.user_id = v_uid
  ) then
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

  v_is_staff := exists (
    select 1 from public.org_members m where m.org_id = v_signup.org_id and m.user_id = v_uid
  );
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
  if not found or not (public.is_org_member(v_org_id) or public.is_platform_admin()) then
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
  left join public.participation_records pr on pr.signup_id = g.id
  where g.shift_id = p_shift_id
  order by g.status, g.queue_seq;
end;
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
  if not public.is_org_member(p_org_id) then
    raise exception 'WK_FORBIDDEN' using errcode = '42501';
  end if;
  perform public._expire_offers();
  return query
  select a.id, a.opportunity_id, op.title, a.volunteer_id,
         p.full_name, p.country_code, p.city, p.bio, p.skills, p.interests, p.languages,
         p.education, p.experience, p.availability,
         coalesce((select sum(pr.hours) from public.participation_records pr where pr.volunteer_id = a.volunteer_id), 0),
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
    select count(*) filter (where g.status = 'attended') as attended,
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
    'verified_hours',       (select coalesce(sum(pr.hours), 0) from public.participation_records pr
                             where pr.org_id = p_org_id),
    'unique_volunteers',    (select count(distinct pr.volunteer_id) from public.participation_records pr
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
    'verified_hours', coalesce((select sum(pr.hours) from public.participation_records pr
                                where pr.volunteer_id = (select auth.uid())), 0),
    'shifts_attended', (select count(*) from public.signups g
                        where g.volunteer_id = (select auth.uid()) and g.status = 'attended'),
    'upcoming_confirmed', (select count(*) from public.signups g
                           where g.volunteer_id = (select auth.uid()) and g.status = 'confirmed'
                             and lower(g.slot) > now()),
    'waitlisted', (select count(*) from public.signups g
                   where g.volunteer_id = (select auth.uid()) and g.status = 'waitlisted'
                     and lower(g.slot) > now()),
    'organizations_helped', (select count(distinct pr.org_id) from public.participation_records pr
                             where pr.volunteer_id = (select auth.uid())),
    'hours_by_cause', coalesce((
      select jsonb_agg(jsonb_build_object('cause', x.cause, 'hours', x.hours) order by x.hours desc)
      from (
        select op.cause, sum(pr.hours) as hours
        from public.participation_records pr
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
  from public.participation_records pr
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
  if not found or v_pr.volunteer_id <> v_uid then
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
    'verified_hours', coalesce((select sum(hours) from public.participation_records), 0)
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
    'completed_events', (select count(distinct pr.shift_id) from public.participation_records pr),
    'verified_hours', coalesce((select sum(pr.hours) from public.participation_records pr), 0),
    'countries', (select count(distinct c) from (select country_code as c from pub union select country_code from orgs) x where c is not null),
    'cities', (select count(distinct lower(btrim(c))) from (select city as c from pub union select city from orgs) y where nullif(btrim(c), '') is not null)
  );
$$;

drop function public.admin_attendance_history(uuid);
drop function public.admin_attendance_records(uuid, integer, integer);
drop function public.admin_attendance_queue(uuid, integer, integer);
drop function public.admin_correct_attendance(uuid, numeric, numeric, text, text);
drop function public.admin_resolve_attendance(uuid, boolean, numeric, text, text);
drop function public._admin_attendance_begin(uuid, text, text);
drop function public._shift_hours(uuid);
drop function public._admin_attendance_rule(uuid, uuid);
drop function public._shift_in_suspension(uuid, timestamptz, timestamptz);
drop function public._org_suspensions(uuid);
drop function public._attendance_reversed(uuid);
drop view public.participation_effective;
drop table public.attendance_correction_notes;
drop table public.attendance_corrections;
drop function public.can_manage_applicants(uuid);
