-- ====================================================================================================
-- PROPOSAL wk27: organization announcements, in-app notification preferences, organization report
-- STATUS: NOT APPLIED. Needs the owner's explicit approval before it is copied into supabase/migrations.
-- Rollback: supabase/proposals/wk27_comms_rollback.sql
-- Tested locally only (PGlite): supabase/tests/local-pglite/wk27_proposal_tests.mjs
--
--  1. Staff of an approved organization write to the people with a confirmed place on an upcoming shift of one opportunity.
--     Two a day for an opportunity, five for an organization. Kept, audited, plain text, no links.
--  2. A person may mute some kinds of in-app notification. Offers, cancellations, account, safety and complaint notices
--     cannot be muted. Enforced by a trigger, so other functions may be redefined freely.
--  3. org_report(): verified results of one organization for a period, for its staff. Corrected hours when wk17 is applied.
-- Reminders and email are NOT included: they need a scheduler and a sender. Independent of wk17-wk26.
-- ====================================================================================================

create table public.announcements (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null references public.organizations (id) on delete cascade,
  opportunity_id uuid not null references public.opportunities (id) on delete cascade,
  title          text not null check (char_length(btrim(title)) between 3 and 120),
  body           text not null check (char_length(btrim(body)) between 10 and 500),
  recipients     integer not null,
  created_by     uuid references public.profiles (id) on delete set null,
  created_at     timestamptz not null default now()
);
create index announcements_org_idx on public.announcements (org_id, created_at desc);
alter table public.announcements enable row level security;
revoke all on table public.announcements from public, anon, authenticated;
grant select on public.announcements to authenticated;
create policy announcements_select on public.announcements for select to authenticated using (public.is_org_member(org_id) or public.is_platform_admin());

create function public.send_announcement(p_opportunity_id uuid, p_title text, p_body text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := auth.uid();
  v_org  uuid;
  v_name text;
  v_to   uuid[];
  v_id   uuid;
begin
  if v_uid is null then
    raise exception 'WK_AUTH_REQUIRED' using errcode = '28000';
  end if;
  perform public._assert_active(v_uid);
  select op.org_id into v_org from public.opportunities op where op.id = p_opportunity_id;
  if v_org is null or not public.is_org_member(v_org) then
    raise exception 'WK_OPPORTUNITY_NOT_FOUND' using errcode = 'P0002';
  end if;
  if coalesce(char_length(btrim(p_title)), 0) not between 3 and 120 or coalesce(char_length(btrim(p_body)), 0) not between 10 and 500
     or p_title || p_body ~* '(https?:|www\.)' then
    raise exception 'WK_INVALID_INPUT' using errcode = '22023';
  end if;
  -- One at a time for an organization, so that the limits hold.
  select o.name into v_name from public.organizations o where o.id = v_org and o.status = 'verified' for update;
  if v_name is null then
    raise exception 'WK_ORG_NOT_VERIFIED' using errcode = 'P0001';
  end if;
  if (select count(*) from public.announcements a where a.org_id = v_org and a.created_at > now() - interval '1 day') >= 5
     or (select count(*) from public.announcements a where a.opportunity_id = p_opportunity_id and a.created_at > now() - interval '1 day') >= 2 then
    raise exception 'WK_ANNOUNCEMENT_LIMIT' using errcode = 'P0001';
  end if;
  select array_agg(distinct g.volunteer_id) into v_to
  from public.signups g join public.shifts s on s.id = g.shift_id join public.profiles p on p.id = g.volunteer_id
  where s.opportunity_id = p_opportunity_id and s.status = 'scheduled' and s.ends_at > now() and g.status = 'confirmed' and p.suspended_at is null;
  if v_to is null then
    raise exception 'WK_ANNOUNCEMENT_NOBODY' using errcode = 'P0001';
  end if;
  insert into public.announcements (org_id, opportunity_id, title, body, recipients, created_by)
  values (v_org, p_opportunity_id, btrim(p_title), btrim(p_body), cardinality(v_to), v_uid) returning id into v_id;
  perform public._notify(u, 'org_announcement', left(v_name || ': ' || btrim(p_title), 160), btrim(p_body), '/me') from unnest(v_to) u;
  insert into public.audit_logs (actor_id, org_id, action, entity_type, entity_id, details)
  values (v_uid, v_org, 'announce', 'announcements', v_id, jsonb_build_object('recipients', cardinality(v_to)));
  return jsonb_build_object('announcement_id', v_id, 'recipients', cardinality(v_to));
end;
$$;

create table public.notification_preferences (
  user_id uuid primary key default auth.uid() references public.profiles (id) on delete cascade,
  muted   text[] not null default '{}' check (
    muted <@ array['org_announcement', 'application_new', 'application_withdrawn', 'application_review', 'offer_declined', 'hours_verified'] and cardinality(muted) <= 6)
);
alter table public.notification_preferences enable row level security;
revoke all on table public.notification_preferences from public, anon, authenticated;
grant select, insert (user_id, muted), update (muted) on public.notification_preferences to authenticated;
create policy notification_preferences_own on public.notification_preferences for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create function public.tg_muted_notification()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.notification_preferences n where n.user_id = new.user_id and new.kind = any (n.muted)) then
    return null;
  end if;
  return new;
end;
$$;
create trigger notifications_muted before insert on public.notifications for each row
  when (new.kind in ('org_announcement', 'application_new', 'application_withdrawn', 'application_review', 'offer_declined', 'hours_verified'))
  execute function public.tg_muted_notification();

create function public.org_report(p_org_id uuid, p_from date, p_to date)
returns table (opportunity_id uuid, title text, shifts_held bigint, volunteers bigint, sessions bigint, verified_hours numeric, no_shows bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_org_member(p_org_id) then
    raise exception 'WK_FORBIDDEN' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 366 then
    raise exception 'WK_INVALID_INPUT' using errcode = '22023';
  end if;
  return query execute format($q$
    select op.id, op.title, count(distinct s.id), count(distinct r.volunteer_id), count(distinct r.id), coalesce(sum(r.hours), 0),
           (select count(*) from public.signups g join public.shifts x on x.id = g.shift_id
            where x.opportunity_id = op.id and x.status = 'scheduled' and g.status = 'no_show' and (x.starts_at at time zone 'utc')::date between $2 and $3)
    from public.opportunities op
    join public.shifts s on s.opportunity_id = op.id and s.status = 'scheduled' and s.ends_at <= now() and (s.starts_at at time zone 'utc')::date between $2 and $3
    left join public.%I r on r.shift_id = s.id
    where op.org_id = $1
    group by op.id, op.title
    order by op.title, op.id
  $q$, case when to_regclass('public.participation_effective') is null then 'participation_records' else 'participation_effective' end)
  using p_org_id, p_from, p_to;
end;
$$;

revoke execute on function public.tg_muted_notification(), public.send_announcement(uuid, text, text), public.org_report(uuid, date, date) from public, anon, authenticated;
grant execute on function public.send_announcement(uuid, text, text), public.org_report(uuid, date, date) to authenticated;
