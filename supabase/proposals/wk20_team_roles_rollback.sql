-- ====================================================================================================
-- ROLLBACK for wk20. NOT APPLIED. Restores the shift guard from wk02 and removes the two functions. No row changes:
-- roles already changed and memberships already ended stay as they are.
-- ====================================================================================================

drop function public.set_org_member_role(uuid, uuid, public.org_role);
drop function public.leave_organization(uuid);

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
