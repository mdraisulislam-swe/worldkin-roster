-- ====================================================================================================
-- PROPOSAL wk21: demo marker, honest public statistics, name lock, evidence behind an approval
-- STATUS: NOT APPLIED. Needs the owner's explicit approval before it is copied into supabase/migrations.
-- Rollback: supabase/proposals/wk21_trust_rollback.sql
-- Tested locally only (PGlite): supabase/tests/local-pglite/wk21_proposal_tests.mjs
--
--  1. organizations.is_demo, profiles.is_demo: false for everyone. NOTHING is marked here: the owner decides which existing
--     organizations and accounts are demo. An organization is marked by admin_set_org_demo() (which adds "(Demo)" to the
--     name, so the label the app already shows is true); an account by the operator:
--       update public.profiles set is_demo = true where id = '...';
--  2. public_stats(): the counts of platform_stats() without demo organizations and demo accounts. A new function, so that
--     wk17, which redefines platform_stats(), cannot bring demo data back. It uses corrected hours when wk17 is applied.
--  3. Once an organization was reviewed, its name cannot be changed by its own admins. A platform administrator can, with a
--     reason. Other fields are unchanged.
--  4. organization_checks: what an administrator checked, private, never edited or deleted. A first approval needs a current
--     'group_confirmed' check (not for demo). Organizations already approved, and reinstatements, are not affected.
-- Every reason and piece of evidence is readable by platform administrators only (audit rows without an organization).
-- Independent of wk17, wk18, wk19 and wk20.
-- ====================================================================================================

-- ---- 1. demo marker -------------------------------------------------------------------------------------------------
alter table public.organizations add column is_demo boolean not null default false;
alter table public.profiles add column is_demo boolean not null default false;
alter table public.organizations add constraint organizations_demo_name check (not is_demo or name ~* '\(demo\)\s*$');

-- ---- 2. public statistics -------------------------------------------------------------------------------------------
create function public.public_stats()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_hours  numeric;
  v_events bigint;
begin
  -- Original hours, or corrected hours when wk17 is applied.
  execute format($q$
    select coalesce(sum(pr.hours), 0), count(distinct pr.shift_id)
    from public.%I pr
    join public.organizations o on o.id = pr.org_id
    join public.profiles p on p.id = pr.volunteer_id
    where not o.is_demo and not p.is_demo
  $q$, case when to_regclass('public.participation_effective') is null then 'participation_records' else 'participation_effective' end)
  into v_hours, v_events;

  return (
    with orgs as (
      select o.id, o.country_code, o.city from public.organizations o where o.status = 'verified' and not o.is_demo
    ), pub as (
      select op.country_code, op.city from public.opportunities op join orgs o on o.id = op.org_id where op.status = 'published'
    )
    select jsonb_build_object(
      'volunteers', (select count(*) from public.profiles p where p.platform_role = 'volunteer' and p.suspended_at is null and not p.is_demo),
      'verified_organizations', (select count(*) from orgs),
      'active_opportunities', (select count(*) from pub),
      'completed_events', v_events,
      'verified_hours', v_hours,
      'countries', (select count(distinct c) from (select country_code as c from pub union select country_code from orgs) x where c is not null),
      'cities', (select count(distinct lower(btrim(c))) from (select city as c from pub union select city from orgs) y where nullif(btrim(c), '') is not null)
    )
  );
end;
$$;

-- ---- 3. name lock ---------------------------------------------------------------------------------------------------
-- Not SECURITY DEFINER: current_user is the caller for a direct edit, and the owner inside a reviewed function.
create function public.tg_org_name_lock()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.name is distinct from old.name and old.status <> 'pending' and current_user::text in ('anon', 'authenticated') then
    raise exception 'WK_ORG_NAME_LOCKED' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger organizations_name_lock before update of name on public.organizations
  for each row execute function public.tg_org_name_lock();

-- Shared start of the administrator functions: role, reason, conflict of interest; locks the organization.
create function public._admin_org_begin(p_org_id uuid, p_reason text)
returns public.organizations
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org public.organizations%rowtype;
begin
  if auth.uid() is null then
    raise exception 'WK_AUTH_REQUIRED' using errcode = '28000';
  end if;
  if not public.is_platform_admin() then
    raise exception 'WK_FORBIDDEN' using errcode = '42501';
  end if;
  if coalesce(char_length(btrim(p_reason)), 0) not between 10 and 500 then
    raise exception 'WK_REASON_REQUIRED' using errcode = '22023';
  end if;
  select * into v_org from public.organizations o where o.id = p_org_id for update;
  if not found then
    raise exception 'WK_ORG_NOT_FOUND' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.org_members m where m.org_id = p_org_id and m.user_id = auth.uid()) then
    raise exception 'WK_CONFLICT_OF_INTEREST' using errcode = '42501';
  end if;
  return v_org;
end;
$$;

create function public.admin_rename_organization(p_org_id uuid, p_name text, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org  public.organizations%rowtype := public._admin_org_begin(p_org_id, p_reason);
  v_name text := btrim(p_name);
begin
  if coalesce(char_length(v_name), 0) not between 2 and 120 then
    raise exception 'WK_INVALID_INPUT' using errcode = '22023', detail = 'name';
  end if;
  if v_org.is_demo and v_name !~* '\(demo\)$' then
    raise exception 'WK_DEMO_NAME' using errcode = 'P0001';
  end if;
  if v_name = v_org.name then
    return jsonb_build_object('org_id', p_org_id, 'changed', false);
  end if;
  update public.organizations set name = v_name where id = p_org_id;
  insert into public.audit_logs (actor_id, org_id, action, entity_type, entity_id, details)
  values (auth.uid(), null, 'rename', 'organizations', p_org_id, jsonb_build_object('from', v_org.name, 'to', v_name, 'reason', btrim(p_reason)));
  perform public._notify_org_admins(p_org_id, 'org_status', 'Organization name changed', 'A Worldkin administrator changed the name to: ' || v_name, '/org/' || p_org_id);
  return jsonb_build_object('org_id', p_org_id, 'changed', true);
end;
$$;

create function public.admin_set_org_demo(p_org_id uuid, p_demo boolean, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org  public.organizations%rowtype := public._admin_org_begin(p_org_id, p_reason);
  v_name text;
begin
  if p_demo is null then
    raise exception 'WK_INVALID_INPUT' using errcode = '22023';
  end if;
  if p_demo = v_org.is_demo then
    return jsonb_build_object('org_id', p_org_id, 'changed', false);
  end if;
  v_name := v_org.name;
  if p_demo and v_name !~* '\(demo\)\s*$' then
    v_name := btrim(left(v_name, 113)) || ' (Demo)';
  end if;
  update public.organizations set is_demo = p_demo, name = v_name where id = p_org_id;
  insert into public.audit_logs (actor_id, org_id, action, entity_type, entity_id, details)
  values (auth.uid(), null, case when p_demo then 'mark_demo' else 'unmark_demo' end, 'organizations', p_org_id, jsonb_build_object('reason', btrim(p_reason)));
  perform public._notify_org_admins(p_org_id, 'org_status',
    case when p_demo then 'Marked as a demo organization' else 'No longer marked as a demo organization' end, null, '/org/' || p_org_id);
  return jsonb_build_object('org_id', p_org_id, 'changed', true, 'name', v_name);
end;
$$;

-- ---- 4. evidence ----------------------------------------------------------------------------------------------------
create table public.organization_checks (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references public.organizations (id) on delete restrict,
  kind          text not null check (kind in ('group_confirmed', 'registration_reviewed', 'safeguarding_reviewed')),
  evidence      text not null check (char_length(btrim(evidence)) between 10 and 500),
  expires_on    date,
  reviewed_by   uuid not null references public.profiles (id) on delete restrict,
  reviewed_at   timestamptz not null default now(),
  revoked_at    timestamptz,
  revoked_by    uuid references public.profiles (id) on delete restrict,
  revoke_reason text check (char_length(btrim(revoke_reason)) between 10 and 500),
  constraint organization_checks_revoked check ((revoked_at is null) = (revoked_by is null) and (revoked_at is null) = (revoke_reason is null))
);
create index organization_checks_org_idx on public.organization_checks (org_id, kind, reviewed_at desc);
alter table public.organization_checks enable row level security;
revoke all on table public.organization_checks from public, anon, authenticated;
grant select on public.organization_checks to authenticated;
create policy organization_checks_select on public.organization_checks
  for select to authenticated using (public.is_platform_admin());

-- A check can only be added, or revoked once. Nothing else changes, for anyone.
create function public.tg_org_checks_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and old.revoked_at is null and new.revoked_at is not null
     and (to_jsonb(new) - array['revoked_at', 'revoked_by', 'revoke_reason']) = (to_jsonb(old) - array['revoked_at', 'revoked_by', 'revoke_reason']) then
    return new;
  end if;
  raise exception 'WK_APPEND_ONLY' using errcode = '42501';
end;
$$;
create trigger organization_checks_guard before update or delete on public.organization_checks
  for each row execute function public.tg_org_checks_guard();
create trigger organization_checks_no_truncate before truncate on public.organization_checks
  for each statement execute function public.tg_block_mutation();

create function public._has_current_check(p_org_id uuid, p_kind text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.organization_checks c
    where c.org_id = p_org_id and c.kind = p_kind and c.revoked_at is null
      and (c.expires_on is null or c.expires_on >= (now() at time zone 'utc')::date)
  );
$$;

create function public.admin_record_org_check(p_org_id uuid, p_kind text, p_evidence text, p_expires_on date default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org public.organizations%rowtype;
  v_id  uuid;
begin
  if coalesce(char_length(btrim(p_evidence)), 0) not between 10 and 500 then
    raise exception 'WK_EVIDENCE_REQUIRED' using errcode = '22023';
  end if;
  v_org := public._admin_org_begin(p_org_id, p_evidence);
  if p_kind is null or p_kind not in ('group_confirmed', 'registration_reviewed', 'safeguarding_reviewed')
     or p_expires_on <= (now() at time zone 'utc')::date then
    raise exception 'WK_INVALID_INPUT' using errcode = '22023';
  end if;
  if v_org.is_demo then
    raise exception 'WK_DEMO_ORG' using errcode = 'P0001';
  end if;
  insert into public.organization_checks (org_id, kind, evidence, expires_on, reviewed_by)
  values (p_org_id, p_kind, btrim(p_evidence), p_expires_on, auth.uid()) returning id into v_id;
  insert into public.audit_logs (actor_id, org_id, action, entity_type, entity_id, details)
  values (auth.uid(), null, 'record_check', 'organization_checks', v_id, jsonb_build_object('org_id', p_org_id, 'kind', p_kind));
  return v_id;
end;
$$;

create function public.admin_revoke_org_check(p_check_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_check public.organization_checks%rowtype;
begin
  if auth.uid() is null then
    raise exception 'WK_AUTH_REQUIRED' using errcode = '28000';
  end if;
  if not public.is_platform_admin() then
    raise exception 'WK_FORBIDDEN' using errcode = '42501';
  end if;
  select * into v_check from public.organization_checks c where c.id = p_check_id for update;
  if not found then
    raise exception 'WK_CHECK_NOT_FOUND' using errcode = 'P0002';
  end if;
  perform public._admin_org_begin(v_check.org_id, p_reason);
  if v_check.revoked_at is not null then
    raise exception 'WK_INVALID_STATE' using errcode = 'P0001';
  end if;
  update public.organization_checks set revoked_at = now(), revoked_by = auth.uid(), revoke_reason = btrim(p_reason) where id = p_check_id;
  insert into public.audit_logs (actor_id, org_id, action, entity_type, entity_id, details)
  values (auth.uid(), null, 'revoke_check', 'organization_checks', p_check_id, jsonb_build_object('org_id', v_check.org_id, 'kind', v_check.kind));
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

  -- wk21: a first approval needs a recorded, current check that the group confirmed its representative. Demo organizations
  -- are labelled instead. Reinstating is not a first approval.
  if v_org.status = 'pending' and p_decision = 'verified' and not v_org.is_demo
     and not public._has_current_check(p_org_id, 'group_confirmed') then
    raise exception 'WK_EVIDENCE_MISSING' using errcode = 'P0001';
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

revoke execute on function
  public._admin_org_begin(uuid, text), public._has_current_check(uuid, text), public.tg_org_name_lock(), public.tg_org_checks_guard()
  from public, anon, authenticated;
revoke execute on function
  public.public_stats(), public.admin_rename_organization(uuid, text, text), public.admin_set_org_demo(uuid, boolean, text),
  public.admin_record_org_check(uuid, text, text, date), public.admin_revoke_org_check(uuid, text)
  from public, anon, authenticated;
grant execute on function public.public_stats() to anon, authenticated;
grant execute on function
  public.admin_rename_organization(uuid, text, text), public.admin_set_org_demo(uuid, boolean, text),
  public.admin_record_org_check(uuid, text, text, date), public.admin_revoke_org_check(uuid, text)
  to authenticated;
