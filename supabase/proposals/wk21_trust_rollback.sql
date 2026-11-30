-- ====================================================================================================
-- ROLLBACK for wk21. NOT APPLIED. Restores review_organization from wk04 and removes the rest.
-- It REFUSES to run while a check is recorded, because that would destroy the evidence behind approvals.
-- Names given by administrators stay. Demo marks are lost: export them first.
-- ====================================================================================================

do $$
begin
  if exists (select 1 from public.organization_checks) then
    raise exception 'WK21_ROLLBACK_BLOCKED: organization checks exist';
  end if;
end;
$$;

create or replace function public.review_organization(
  p_org_id   uuid,
  p_decision public.org_status,
  p_reason   text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_org public.organizations%rowtype;
begin
  if v_uid is null then
    raise exception 'WK_AUTH_REQUIRED' using errcode = '28000';
  end if;
  if not public.is_platform_admin() then
    raise exception 'WK_FORBIDDEN' using errcode = '42501';
  end if;

  select * into v_org from public.organizations o where o.id = p_org_id for update;
  if not found then
    raise exception 'WK_ORG_NOT_FOUND' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.org_members m where m.org_id = p_org_id and m.user_id = v_uid) then
    raise exception 'WK_CONFLICT_OF_INTEREST' using errcode = '42501';
  end if;
  if not (v_org.status = 'pending'   and p_decision in ('verified', 'rejected')
       or v_org.status = 'verified'  and p_decision = 'suspended'
       or v_org.status = 'suspended' and p_decision = 'verified') then
    raise exception 'WK_INVALID_TRANSITION' using errcode = 'P0001',
      detail = format('organization %s -> %s', v_org.status, p_decision);
  end if;
  if p_decision in ('rejected', 'suspended') and nullif(btrim(p_reason), '') is null then
    raise exception 'WK_REASON_REQUIRED' using errcode = '22023';
  end if;

  update public.organizations
     set status = p_decision,
         status_reason = left(nullif(btrim(p_reason), ''), 500),
         reviewed_by = v_uid,
         reviewed_at = now()
   where id = p_org_id;

  return jsonb_build_object('org_id', p_org_id, 'from', v_org.status, 'to', p_decision);
end;
$$;

drop function public.admin_revoke_org_check(uuid, text);
drop function public.admin_record_org_check(uuid, text, text, date);
drop function public.admin_set_org_demo(uuid, boolean, text);
drop function public.admin_rename_organization(uuid, text, text);
drop function public._has_current_check(uuid, text);
drop function public._admin_org_begin(uuid, text);
drop table public.organization_checks;
drop function public.tg_org_checks_guard();
drop trigger organizations_name_lock on public.organizations;
drop function public.tg_org_name_lock();
drop function public.public_stats();
alter table public.organizations drop constraint organizations_demo_name, drop column is_demo;
alter table public.profiles drop column is_demo;
