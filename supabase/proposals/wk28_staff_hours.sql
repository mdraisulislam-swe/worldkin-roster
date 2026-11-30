-- ====================================================================================================
-- PROPOSAL wk28: staff cannot earn verified hours at their own organization (owner decision on N2, 2026-11-30)
-- STATUS: NOT APPLIED. Needs the owner's explicit approval before it is copied into supabase/migrations.
-- Rollback: supabase/proposals/wk28_staff_hours_rollback.sql
-- Test cases for Final QA: supabase/tests/local-pglite/wk28_proposal_tests.mjs
--
-- "Staff" = any row in org_members for that organization, with any role, also when suspended.
--  1. Sign-up: staff cannot take a place on a shift of their own organization, by instant sign-up or by an accepted offer.
--     (Applying is already refused by apply_to_opportunity; that function is not changed.)
--  2. Work times: another active staff member marks the work as started, then as completed. Each time is the database clock,
--     never sent by the client; written once, cannot be changed or deleted, audited. mark_work_started / mark_work_completed.
--     Hours need both marks and cannot be more than the time between them (nor more than the planned shift, as before).
--     Nothing is assumed: without both marks no hours can be verified. Absence needs no mark.
--  3. Hours: no record if the person was staff of that organization at any time between signing up and that ACTUAL completion,
--     also when they left again. Work completed before becoming staff stays eligible, confirmed by another staff member.
--  4. Two people cannot confirm each other: if the volunteer ever confirmed the verifier's hours, anywhere, another staff
--     member must confirm. Volunteering at any other organization stays possible.
-- Self-confirmation stays refused by the existing rule. Triggers are used, so other proposals may redefine the functions.
-- Existing sign-ups and records are not changed. Independent of wk17-wk27. The planned end of a shift is not used for rule 3.
-- ====================================================================================================

create function public.tg_no_staff_signup()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.org_members m where m.org_id = new.org_id and m.user_id = new.volunteer_id) then
    raise exception 'WK_CONFLICT_OF_INTEREST' using errcode = '42501', detail = 'staff of this organization';
  end if;
  return new;
end;
$$;
create trigger signups_no_staff before insert on public.signups for each row execute function public.tg_no_staff_signup();

create table public.work_marks (
  id           uuid primary key default gen_random_uuid(),
  signup_id    uuid not null references public.signups (id) on delete restrict,
  org_id       uuid not null references public.organizations (id) on delete restrict,
  volunteer_id uuid not null references public.profiles (id) on delete restrict,
  kind         text not null check (kind in ('started', 'completed')),
  marked_at    timestamptz not null,
  marked_by    uuid not null references public.profiles (id) on delete restrict check (marked_by <> volunteer_id),
  unique (signup_id, kind)
);
alter table public.work_marks enable row level security;
revoke all on table public.work_marks from public, anon, authenticated;
grant select on public.work_marks to authenticated;
create policy work_marks_select on public.work_marks for select to authenticated
  using (volunteer_id = (select auth.uid()) or public.is_org_member(org_id) or public.is_platform_admin());
create trigger work_marks_append_only before update or delete on public.work_marks for each row execute function public.tg_block_mutation();
create trigger work_marks_no_truncate before truncate on public.work_marks for each statement execute function public.tg_block_mutation();
create trigger work_marks_audit after insert on public.work_marks for each row execute function public.tg_audit();

create function public._mark_work(p_signup_id uuid, p_kind text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := auth.uid();
  v_signup public.signups%rowtype;
  v_shift  public.shifts%rowtype;
  v_at     timestamptz;
  v_start  timestamptz;
begin
  if v_uid is null then
    raise exception 'WK_AUTH_REQUIRED' using errcode = '28000';
  end if;
  perform public._assert_active(v_uid);
  -- Lock order as in record_attendance: shift, then sign-up.
  select s.* into v_shift from public.shifts s where s.id = (select g.shift_id from public.signups g where g.id = p_signup_id) for update;
  select g.* into v_signup from public.signups g where g.id = p_signup_id for update;
  if v_signup.id is null or not exists (select 1 from public.org_members m where m.org_id = v_signup.org_id and m.user_id = v_uid) then
    raise exception 'WK_SIGNUP_NOT_FOUND' using errcode = 'P0002';
  end if;
  if v_signup.volunteer_id = v_uid then
    raise exception 'WK_SELF_VERIFICATION' using errcode = '42501';
  end if;
  select c.marked_at into v_at from public.work_marks c where c.signup_id = p_signup_id and c.kind = p_kind;
  if found then  -- the first time stays
    return jsonb_build_object('signup_id', p_signup_id, 'kind', p_kind, 'marked_at', v_at, 'replayed', true);
  end if;
  if v_signup.status <> 'confirmed' or v_shift.status = 'cancelled' then
    raise exception 'WK_INVALID_STATE' using errcode = 'P0001';
  end if;
  if clock_timestamp() < v_shift.starts_at then
    raise exception 'WK_SHIFT_NOT_STARTED' using errcode = 'P0001';
  end if;
  if clock_timestamp() > v_shift.ends_at + interval '7 days' then
    raise exception 'WK_ATTENDANCE_WINDOW_CLOSED' using errcode = 'P0001';
  end if;
  if p_kind = 'completed' then
    select c.marked_at into v_start from public.work_marks c where c.signup_id = p_signup_id and c.kind = 'started';
    if not found then
      raise exception 'WK_WORK_NOT_STARTED' using errcode = 'P0001';
    end if;
  end if;
  insert into public.work_marks (signup_id, org_id, volunteer_id, kind, marked_at, marked_by)
  values (p_signup_id, v_signup.org_id, v_signup.volunteer_id, p_kind, clock_timestamp(), v_uid) returning marked_at into v_at;
  return jsonb_build_object('signup_id', p_signup_id, 'kind', p_kind, 'marked_at', v_at, 'replayed', false);
end;
$$;
create function public.mark_work_started(p_signup_id uuid) returns jsonb language sql security definer set search_path = '' as $$
  select public._mark_work(p_signup_id, 'started');
$$;
create function public.mark_work_completed(p_signup_id uuid) returns jsonb language sql security definer set search_path = '' as $$
  select public._mark_work(p_signup_id, 'completed');
$$;

create function public.tg_independent_hours()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_since timestamptz;
  v_start timestamptz;
  v_done  timestamptz;
  v_max   numeric;
begin
  select g.created_at into v_since from public.signups g where g.id = new.signup_id;
  select c.marked_at into v_start from public.work_marks c where c.signup_id = new.signup_id and c.kind = 'started';
  select c.marked_at into v_done from public.work_marks c where c.signup_id = new.signup_id and c.kind = 'completed';
  -- Without a completion the staff rule looks at this moment, so that the reason given is the right one.
  -- Still staff, and became staff no later than the completion; or left after signing up, having become staff no later than it.
  if exists (select 1 from public.org_members m where m.org_id = new.org_id and m.user_id = new.volunteer_id and m.created_at <= coalesce(v_done, clock_timestamp()))
     or exists (select 1 from public.audit_logs a
                where a.entity_type = 'org_members' and a.action = 'delete' and a.org_id = new.org_id
                  and a.entity_id = new.volunteer_id and a.occurred_at >= v_since
                  and coalesce((a.details ->> 'created_at')::timestamptz, '-infinity') <= coalesce(v_done, clock_timestamp())) then
    raise exception 'WK_CONFLICT_OF_INTEREST' using errcode = '42501', detail = 'staff of this organization';
  end if;
  if v_start is null or v_done is null then
    raise exception 'WK_WORK_TIME_MISSING' using errcode = 'P0001';
  end if;
  v_max := trunc((extract(epoch from (v_done - v_start)) / 3600.0)::numeric, 2);  -- rounded down
  if new.hours > v_max then
    raise exception 'WK_HOURS_EXCEED_RECORDED' using errcode = '22023', detail = format('recorded %s', v_max);
  end if;
  -- One at a time for a pair of people, so that both cannot confirm each other in the same instant.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
    least(new.volunteer_id, new.verified_by)::text || greatest(new.volunteer_id, new.verified_by)::text, 28));
  if exists (select 1 from public.participation_records r where r.volunteer_id = new.verified_by and r.verified_by = new.volunteer_id) then
    raise exception 'WK_RECIPROCAL_VERIFICATION' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger participation_independent before insert on public.participation_records for each row execute function public.tg_independent_hours();

revoke execute on function public.tg_no_staff_signup(), public.tg_independent_hours(), public._mark_work(uuid, text), public.mark_work_started(uuid), public.mark_work_completed(uuid) from public, anon, authenticated;
grant execute on function public.mark_work_started(uuid), public.mark_work_completed(uuid) to authenticated;
