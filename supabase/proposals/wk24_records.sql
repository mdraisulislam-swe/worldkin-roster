-- ====================================================================================================
-- PROPOSAL wk24: certificate check, opt-in experience passport, public explanation of organization checks
-- STATUS: NOT APPLIED. Needs the owner's explicit approval before it is copied into supabase/migrations.
-- Needs wk21. Rollback: supabase/proposals/wk24_records_rollback.sql
-- Tested locally only (PGlite): supabase/tests/local-pglite/wk24_proposal_tests.mjs
--
--  1. A volunteer may create a secret link to ONE certificate or to their passport. Nothing is shared without it. Only a
--     hash of the link is stored, so nobody, administrators included, can read it later. One active link of each kind;
--     a new one ends the old one. It can be ended at any time and may expire.
--  2. The link shows: name, verified hours, date (no time or place), opportunity, organization, cause and the skills the
--     listing asked for. No contact details, location, photo, reviews or self-declared data. Demo organizations are left
--     out. Corrected hours are used when wk17 is applied. Nothing is shown for a suspended account.
--  3. public_org_checks(): which checks are current for an approved organization, and when. Never the evidence.
-- ====================================================================================================

do $$
begin
  if to_regclass('public.organization_checks') is null then
    raise exception 'WK24_REQUIRES_WK21';
  end if;
end;
$$;

create table public.record_shares (
  id               uuid primary key default gen_random_uuid(),
  volunteer_id     uuid not null references public.profiles (id) on delete cascade,
  participation_id uuid references public.participation_records (id) on delete cascade, -- null: the whole passport
  token_hash       bytea not null unique,
  expires_at       timestamptz,
  revoked_at       timestamptz,
  created_at       timestamptz not null default now()
);
create unique index record_shares_active_idx on public.record_shares (volunteer_id, coalesce(participation_id, volunteer_id)) where revoked_at is null;
alter table public.record_shares enable row level security;
revoke all on table public.record_shares from public, anon, authenticated;
grant select (id, volunteer_id, participation_id, expires_at, revoked_at, created_at) on public.record_shares to authenticated;
create policy record_shares_select on public.record_shares for select to authenticated using (volunteer_id = (select auth.uid()));

create function public.create_record_share(p_participation_id uuid default null, p_days integer default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := auth.uid();
  -- Two random UUIDs: 244 random bits. Returned once, never stored.
  v_token text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  v_until timestamptz;
begin
  if v_uid is null then
    raise exception 'WK_AUTH_REQUIRED' using errcode = '28000';
  end if;
  perform public._assert_active(v_uid);
  if p_days is not null and p_days not between 1 and 365 then
    raise exception 'WK_INVALID_INPUT' using errcode = '22023';
  end if;
  if p_participation_id is not null and not exists (select 1 from public.participation_records r where r.id = p_participation_id and r.volunteer_id = v_uid) then
    raise exception 'WK_PARTICIPATION_NOT_FOUND' using errcode = 'P0002';
  end if;
  perform 1 from public.profiles p where p.id = v_uid for update;
  update public.record_shares s set revoked_at = now()
  where s.volunteer_id = v_uid and s.revoked_at is null and s.participation_id is not distinct from p_participation_id;
  v_until := now() + make_interval(days => p_days);
  insert into public.record_shares (volunteer_id, participation_id, token_hash, expires_at)
  values (v_uid, p_participation_id, sha256(convert_to(v_token, 'UTF8')), v_until);
  return jsonb_build_object('token', v_token, 'expires_at', v_until);
end;
$$;

-- Ending a link must always work, also for a suspended person.
create function public.revoke_record_share(p_share_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'WK_AUTH_REQUIRED' using errcode = '28000';
  end if;
  update public.record_shares s set revoked_at = now() where s.id = p_share_id and s.volunteer_id = auth.uid() and s.revoked_at is null;
  if not found then
    raise exception 'WK_SHARE_NOT_FOUND' using errcode = 'P0002';
  end if;
end;
$$;

-- For anyone who has the link. Null for an unknown, ended or expired one: no difference can be seen.
create function public.shared_record(p_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_s    public.record_shares%rowtype;
  v_name text;
  v_rows jsonb;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then
    return null;
  end if;
  select s.* into v_s from public.record_shares s
  where s.token_hash = sha256(convert_to(p_token, 'UTF8')) and s.revoked_at is null and (s.expires_at is null or s.expires_at > now());
  if not found then
    return null;
  end if;
  select p.full_name into v_name from public.profiles p where p.id = v_s.volunteer_id and p.suspended_at is null and not p.is_demo;
  if v_name is null then
    return null;
  end if;
  execute format($q$
    select jsonb_agg(jsonb_build_object('date', (s.starts_at at time zone 'utc')::date, 'hours', r.hours, 'opportunity', op.title, 'cause', op.cause,
                                        'organization', o.name, 'skills', op.skills_wanted) order by s.starts_at desc, r.id)
    from public.%I r
    join public.shifts s on s.id = r.shift_id
    join public.opportunities op on op.id = s.opportunity_id
    join public.organizations o on o.id = r.org_id
    where r.volunteer_id = $1 and ($2 is null or r.id = $2) and not o.is_demo and r.hours > 0
  $q$, case when to_regclass('public.participation_effective') is null then 'participation_records' else 'participation_effective' end)
  into v_rows using v_s.volunteer_id, v_s.participation_id;
  if v_rows is null then
    return null;
  end if;
  return jsonb_build_object('kind', case when v_s.participation_id is null then 'passport' else 'certificate' end, 'name', v_name,
    'entries', v_rows, 'hours', (select sum((e ->> 'hours')::numeric) from jsonb_array_elements(v_rows) e), 'checked_at', now());
end;
$$;

create function public.public_org_checks(p_org_id uuid)
returns table (kind text, checked_on date)
language sql
stable
security definer
set search_path = ''
as $$
  select c.kind, max((c.reviewed_at at time zone 'utc')::date)
  from public.organization_checks c
  join public.organizations o on o.id = c.org_id
  where c.org_id = p_org_id and o.status = 'verified' and not o.is_demo and c.revoked_at is null
    and (c.expires_on is null or c.expires_on >= (now() at time zone 'utc')::date)
  group by c.kind
  order by c.kind;
$$;

revoke execute on function public.create_record_share(uuid, integer), public.revoke_record_share(uuid), public.shared_record(text), public.public_org_checks(uuid) from public, anon, authenticated;
grant execute on function public.create_record_share(uuid, integer), public.revoke_record_share(uuid) to authenticated;
grant execute on function public.shared_record(text), public.public_org_checks(uuid) to anon, authenticated;
