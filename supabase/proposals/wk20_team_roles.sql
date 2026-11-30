-- ====================================================================================================
-- PROPOSAL wk20: change a member's role, leave an organization, protect open offers when a shift is edited
-- STATUS: NOT APPLIED. Needs the owner's explicit approval before it is copied into supabase/migrations.
-- Rollback: supabase/proposals/wk20_team_roles_rollback.sql
-- Tested locally only (PGlite): supabase/tests/local-pglite/wk20_proposal_tests.mjs
--
--  1. set_org_member_role(): an active organization admin changes another member's or their own role.
--  2. leave_organization(): a person ends their own membership; nobody else is needed.
--  Both keep at least one ACTIVE (not suspended) organization admin, lock the organization row so that two people cannot
--  both stop being the last one, are written to the audit log by the existing trigger, and tell the people concerned.
--  3. tg_shifts_guard(): the time of a shift cannot change while an offer for it is open (sign-ups were already protected).
-- No table, row, policy or existing grant changes. Independent of wk17, wk18 and wk19.
-- ====================================================================================================

create function public.set_org_member_role(p_org_id uuid, p_user_id uuid, p_role public.org_role)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := auth.uid();
  v_role public.org_role;
  v_org  text;
begin
  if v_uid is null then
    raise exception 'WK_AUTH_REQUIRED' using errcode = '28000';
  end if;
  if p_role is null then
    raise exception 'WK_INVALID_INPUT' using errcode = '22023';
  end if;
  perform public._assert_active(v_uid);
  if not public.is_org_admin(p_org_id) then
    raise exception 'WK_FORBIDDEN' using errcode = '42501';
  end if;

  select o.name into v_org from public.organizations o where o.id = p_org_id for update;
  -- Again after the lock: another admin may just have removed or demoted the caller.
  if not public.is_org_admin(p_org_id) then
    raise exception 'WK_FORBIDDEN' using errcode = '42501';
  end if;

  select m.role into v_role from public.org_members m where m.org_id = p_org_id and m.user_id = p_user_id for update;
  if not found then
    raise exception 'WK_MEMBER_NOT_FOUND' using errcode = 'P0002';
  end if;
  if v_role = p_role then
    return jsonb_build_object('org_id', p_org_id, 'user_id', p_user_id, 'role', v_role, 'changed', false);
  end if;
  if p_role = 'org_admin' and exists (select 1 from public.profiles p where p.id = p_user_id and p.suspended_at is not null) then
    raise exception 'WK_MEMBER_SUSPENDED' using errcode = 'P0001';
  end if;
  if v_role = 'org_admin' and not exists (
    select 1 from public.org_members m
    join public.profiles p on p.id = m.user_id
    where m.org_id = p_org_id and m.role = 'org_admin' and m.user_id <> p_user_id and p.suspended_at is null
  ) then
    raise exception 'WK_LAST_ADMIN' using errcode = 'P0001';
  end if;

  update public.org_members m set role = p_role where m.org_id = p_org_id and m.user_id = p_user_id;
  if p_user_id <> v_uid then
    perform public._notify(p_user_id, 'org_role', 'Your role changed: ' || v_org,
      case when p_role = 'org_admin' then 'You are now an organization admin.' else 'You are now a coordinator.' end, '/orgs');
  end if;
  return jsonb_build_object('org_id', p_org_id, 'user_id', p_user_id, 'role', p_role, 'changed', true);
end;
$$;

create function public.leave_organization(p_org_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := auth.uid();
  v_role public.org_role;
  v_org  text;
  v_name text;
begin
  if v_uid is null then
    raise exception 'WK_AUTH_REQUIRED' using errcode = '28000';
  end if;

  select o.name into v_org from public.organizations o where o.id = p_org_id for update;
  -- The own membership only. A suspended person may leave too.
  select m.role into v_role from public.org_members m where m.org_id = p_org_id and m.user_id = v_uid for update;
  if not found then
    raise exception 'WK_MEMBER_NOT_FOUND' using errcode = 'P0002';
  end if;
  if v_role = 'org_admin' and not exists (
    select 1 from public.org_members m
    join public.profiles p on p.id = m.user_id
    where m.org_id = p_org_id and m.role = 'org_admin' and m.user_id <> v_uid and p.suspended_at is null
  ) then
    raise exception 'WK_LAST_ADMIN' using errcode = 'P0001';
  end if;

  delete from public.org_members m where m.org_id = p_org_id and m.user_id = v_uid;
  select p.full_name into v_name from public.profiles p where p.id = v_uid;
  perform public._notify_org_admins(p_org_id, 'org_role', 'A member left: ' || v_org,
    coalesce(v_name, 'A member') || ' left the organization.', '/org/' || p_org_id || '/team');
  return jsonb_build_object('org_id', p_org_id, 'left', true);
end;
$$;

revoke execute on function public.set_org_member_role(uuid, uuid, public.org_role), public.leave_organization(uuid) from public, anon;
grant execute on function public.set_org_member_role(uuid, uuid, public.org_role), public.leave_organization(uuid) to authenticated;

-- ---- 3. shift times and open offers (wk02 definition, one check added) ----------------------------------------------
create or replace function public.tg_shifts_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_opp_status public.opportunity_status;
begin
  if tg_op = 'INSERT' then
    if new.starts_at <= now() and public._is_api_request() then
      raise exception 'WK_SHIFT_IN_PAST' using errcode = 'P0001';
    end if;
    select op.status into v_opp_status from public.opportunities op where op.id = new.opportunity_id;
    if v_opp_status = 'closed' then
      raise exception 'WK_OPPORTUNITY_CLOSED' using errcode = 'P0001';
    end if;
    return new;
  end if;

  -- UPDATE
  if new.org_id is distinct from old.org_id or new.opportunity_id is distinct from old.opportunity_id then
    raise exception 'WK_IMMUTABLE_FIELD' using errcode = '42501', detail = 'shifts.org_id/opportunity_id';
  end if;

  if (new.starts_at is distinct from old.starts_at or new.ends_at is distinct from old.ends_at) then
    if exists (
      select 1 from public.signups g
      where g.shift_id = old.id and g.status <> 'cancelled'
    ) then
      raise exception 'WK_SHIFT_HAS_SIGNUPS'
        using errcode = 'P0001', detail = 'Shift time cannot change after volunteers have signed up';
    end if;
    -- wk20: someone may be about to accept this time.
    if exists (select 1 from public.offers o where o.shift_id = old.id and o.status = 'pending' and o.expires_at > now()) then
      raise exception 'WK_SHIFT_HAS_OFFERS'
        using errcode = 'P0001', detail = 'Shift time cannot change while an offer is open';
    end if;
    if new.starts_at <= now() and public._is_api_request() then
      raise exception 'WK_SHIFT_IN_PAST' using errcode = 'P0001';
    end if;
  end if;

  if old.status = 'cancelled' and new.status <> 'cancelled' then
    raise exception 'WK_INVALID_TRANSITION' using errcode = 'P0001', detail = 'shift cancelled -> scheduled';
  end if;

  return new;
end;
$$;
