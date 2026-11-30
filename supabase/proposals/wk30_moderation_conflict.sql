-- ====================================================================================================
-- PROPOSAL wk30: no administrator decides a case they are involved in (owner decision M08, 2026-11-30)
-- STATUS: NOT APPLIED. Needs the owner's explicit approval before it is copied into supabase/migrations.
-- Rollback: supabase/proposals/wk30_moderation_conflict_rollback.sql
-- Test cases for Final QA: supabase/tests/local-pglite/wk30_proposal_tests.mjs
--
--  Involved = the person wrote the complaint or the review, created the listing, or is staff of the organization concerned,
--  now or at any time since the case began (leaving for a moment does not help).
--  1. Triggers on the tables, so every function and every direct call is covered: complaints (answer, status), listings
--     (closing by a moderator), reviews (hide, restore). Refused: WK_MODERATION_CONFLICT; the case stays as it was.
--  2. Only an administrator who is not involved can decide. With none, the case stays pending.
--  3. escalate_moderation(): a lasting, audited request for an independent decision. It tells the independent administrators,
--     if there are any, and how many there are. The platform owner sees the open ones in work to do (see the decision record).
--  Organization review, person reports and appeals already have their own rule (existing, wk22) and are not changed.
--  Changes made in the database by the operator (no signed-in person) are allowed and are now written to the audit log.
-- Existing cases, decisions and audit entries are not touched. Functions and policies that exist are not redefined.
-- ====================================================================================================

create function public._moderation_involved(p_uid uuid, p_kind text, p_case uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  with c as (
    select k.person, k.org_id, k.since from (
      select x.reporter_id as person, x.org_id, x.created_at as since, 'complaint' as kind, x.id from public.complaints x
      union all
      select x.reporter_id, o.org_id, x.created_at, 'complaint', x.id from public.complaints x join public.opportunities o on o.id = x.opportunity_id
      union all
      select o.created_by, o.org_id, o.created_at, 'listing', o.id from public.opportunities o
      union all
      select f.volunteer_id, f.org_id, f.created_at, 'review', f.id from public.feedback f
    ) k where k.kind = p_kind and k.id = p_case)
  select exists (
    select 1 from c where c.person = p_uid
      or exists (select 1 from public.org_members m where m.org_id = c.org_id and m.user_id = p_uid)
      or exists (select 1 from public.audit_logs a where a.entity_type = 'org_members' and a.action = 'delete'
                   and a.org_id = c.org_id and a.entity_id = p_uid and a.occurred_at >= c.since));
$$;

create function public._independent_admins(p_kind text, p_case uuid)
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select p.id from public.profiles p
  where p.platform_role = 'platform_admin' and p.suspended_at is null and not public._moderation_involved(p.id, p_kind, p_case);
$$;

create function public.tg_moderation_conflict()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := auth.uid();
  v_kind text := tg_argv[0];
begin
  if v_uid is null then  -- the operator, in the database
    if v_kind <> 'listing' then  -- listings are audited already
      insert into public.audit_logs (actor_id, org_id, action, entity_type, entity_id, details)
      values (null, null, 'operator_moderation', tg_table_name, new.id, jsonb_build_object('from', old.status, 'to', new.status));
    end if;
  elsif public._moderation_involved(v_uid, v_kind, old.id) then
    raise exception 'WK_MODERATION_CONFLICT' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger complaints_conflict before update on public.complaints for each row
  when (old.status is distinct from new.status or old.admin_response is distinct from new.admin_response)
  execute function public.tg_moderation_conflict('complaint');
create trigger opportunities_conflict before update on public.opportunities for each row
  when (old.moderated_at is distinct from new.moderated_at or old.moderation_reason is distinct from new.moderation_reason)
  execute function public.tg_moderation_conflict('listing');
create trigger feedback_conflict before update on public.feedback for each row
  when (old.status is distinct from new.status or old.moderated_at is distinct from new.moderated_at)
  execute function public.tg_moderation_conflict('review');

create table public.moderation_escalations (
  id                 uuid primary key default gen_random_uuid(),
  kind               text not null check (kind in ('complaint', 'listing', 'review')),
  case_id            uuid not null,
  note               text not null check (char_length(btrim(note)) between 10 and 500),
  raised_by          uuid not null references public.profiles (id) on delete restrict,
  independent_admins integer not null,
  created_at         timestamptz not null default now(),
  unique (kind, case_id)
);
alter table public.moderation_escalations enable row level security;
revoke all on table public.moderation_escalations from public, anon, authenticated;
grant select on public.moderation_escalations to authenticated;
create policy moderation_escalations_select on public.moderation_escalations for select to authenticated using (public.is_platform_admin());
create trigger moderation_escalations_append_only before update or delete on public.moderation_escalations for each row execute function public.tg_block_mutation();
create trigger moderation_escalations_no_truncate before truncate on public.moderation_escalations for each statement execute function public.tg_block_mutation();

create function public.escalate_moderation(p_kind text, p_case uuid, p_note text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_id  uuid;
  v_to  uuid[];
begin
  if v_uid is null then
    raise exception 'WK_AUTH_REQUIRED' using errcode = '28000';
  end if;
  if not public.is_platform_admin() then
    raise exception 'WK_FORBIDDEN' using errcode = '42501';
  end if;
  perform public._assert_active(v_uid);
  if coalesce(char_length(btrim(p_note)), 0) not between 10 and 500 then
    raise exception 'WK_REASON_REQUIRED' using errcode = '22023';
  end if;
  if not ((p_kind = 'complaint' and exists (select 1 from public.complaints c where c.id = p_case and c.status in ('open', 'in_review')))
       or (p_kind = 'listing' and exists (select 1 from public.opportunities o where o.id = p_case and o.status = 'published'))
       or (p_kind = 'review' and exists (select 1 from public.feedback f where f.id = p_case))) then
    raise exception 'WK_INVALID_STATE' using errcode = 'P0001';
  end if;
  select coalesce(array_agg(x), '{}') into v_to from public._independent_admins(p_kind, p_case) x;
  insert into public.moderation_escalations (kind, case_id, note, raised_by, independent_admins)
  values (p_kind, p_case, btrim(p_note), v_uid, cardinality(v_to)) on conflict (kind, case_id) do nothing returning id into v_id;
  if v_id is null then  -- already escalated: the first request stays
    return jsonb_build_object('replayed', true, 'independent_admins', cardinality(v_to));
  end if;
  insert into public.audit_logs (actor_id, org_id, action, entity_type, entity_id, details)
  values (v_uid, null, 'escalate_moderation', 'moderation_escalations', v_id,
          jsonb_build_object('kind', p_kind, 'case', p_case, 'note', btrim(p_note), 'independent_admins', cardinality(v_to)));
  perform public._notify(u, 'moderation_escalated', 'A case needs an independent decision', null,
                         case p_kind when 'complaint' then '/admin/complaints' when 'listing' then '/admin/opportunities' else '/admin/feedback' end)
  from unnest(v_to) u where u <> v_uid;
  return jsonb_build_object('replayed', false, 'independent_admins', cardinality(v_to));
end;
$$;

revoke execute on function public._moderation_involved(uuid, text, uuid), public._independent_admins(text, uuid), public.tg_moderation_conflict(),
  public.escalate_moderation(text, uuid, text) from public, anon, authenticated;
grant execute on function public.escalate_moderation(text, uuid, text) to authenticated;
