-- ====================================================================================================
-- PROPOSAL wk18 (A2a): a SUSPENDED PERSON loses organization access
-- STATUS: NOT APPLIED. Needs the owner's explicit approval before it is copied into supabase/migrations.
-- Rollback: supabase/proposals/wk18_suspended_person_access_rollback.sql (restores the definitions from wk02 / wk04)
-- Tested locally only (PGlite): supabase/tests/local-pglite/wk18_proposal_tests.mjs
--
-- Today suspension stops four actions, but a suspended member of an organization still reads applicants and works as staff.
--  1. is_org_member / is_org_admin / shares_org_with are false for a suspended caller. Every row policy, storage policy
--     and function that uses them follows.
--  2. Four functions looked at org_members directly, so step 1 alone would NOT have stopped them: record_attendance,
--     update_shift_capacity, cancel_shift, cancel_signup. They now ask is_org_member(); nothing else in them changes.
-- The person keeps their own profile, applications, sign-ups, records and membership row; lifting the suspension
-- restores everything. Platform administration, sessions and sign-in are not touched.
-- NOT COVERED: a suspended ORGANIZATION (wk17), and a suspended platform administrator.
-- Apply BEFORE wk17, which needs it. No table, row, grant or policy changes.
-- ====================================================================================================

-- ---- 1. helpers ----------------------------------------------------------------------------------------------------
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
      -- wk18: a suspended person keeps the membership row but not its access.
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
      -- wk18: a suspended person keeps the membership row but not its access.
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
      -- wk18: not for a suspended caller.
      and exists (select 1 from public.profiles ap where ap.id = me.user_id and ap.suspended_at is null)
  );
$$;

-- ---- 2. functions that bypassed the helpers (wk04, one condition changed in each) ------------------------------------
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
