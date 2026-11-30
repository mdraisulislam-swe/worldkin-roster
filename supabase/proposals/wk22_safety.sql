-- ====================================================================================================
-- PROPOSAL wk22: report a person, blocking, appeals
-- STATUS: NOT APPLIED. Needs the owner's explicit approval before it is copied into supabase/migrations.
-- Rollback: supabase/proposals/wk22_safety_rollback.sql
-- Tested locally only (PGlite): supabase/tests/local-pglite/wk22_proposal_tests.mjs
--
--  1. BLOCKING. A volunteer can stop an organization from sending them NEW offers. An organization admin can stop NEW
--     applications and sign-ups from a volunteer who applied or signed up there before, with a private reason.
--     Existing applications, offers, places and records stay, and an open offer can still be accepted. Nobody is told; the
--     other side sees a neutral message. Platform administrators can see all blocks, so misuse can be found.
--  2. REPORTS about a person, between people connected through the same organization. Private: the reported person and the
--     organization never see them. The reporter sees the status, never the administrators' notes.
--  3. APPEALS of a suspension, a rejected or suspended organization, or a hidden review. One per decision. The answer has a
--     reason. Accepting one undoes the decision in the same step, only if it is still in force.
-- Blocking uses triggers, so wk16, wk17 and wk20 can redefine their functions freely. No existing function changes.
-- With one platform administrator, the same person may have made the decision that is appealed. A second one is needed for
-- an independent answer.
-- ====================================================================================================

-- ---- 1. blocking -----------------------------------------------------------------------------------------------------
create table public.org_volunteer_blocks (
  org_id       uuid not null references public.organizations (id) on delete cascade,
  volunteer_id uuid not null references public.profiles (id) on delete cascade,
  side         text not null check (side in ('volunteer', 'organization')),
  reason       text check (char_length(btrim(reason)) between 10 and 500),
  created_by   uuid not null references public.profiles (id) on delete cascade,
  created_at   timestamptz not null default now(),
  primary key (org_id, volunteer_id, side),
  constraint org_volunteer_blocks_reason check ((side = 'organization') = (reason is not null))
);
create index org_volunteer_blocks_volunteer_idx on public.org_volunteer_blocks (volunteer_id);
alter table public.org_volunteer_blocks enable row level security;
revoke all on table public.org_volunteer_blocks from public, anon, authenticated;
grant select on public.org_volunteer_blocks to authenticated;
-- Each side sees only its own blocks.
create policy org_volunteer_blocks_select on public.org_volunteer_blocks
  for select to authenticated using (
    (side = 'volunteer' and volunteer_id = (select auth.uid()))
    or (side = 'organization' and public.is_org_admin(org_id))
    or public.is_platform_admin());

-- A volunteer's own choice; no connection or reason needed, also while suspended.
create function public.set_org_block(p_org_id uuid, p_on boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'WK_AUTH_REQUIRED' using errcode = '28000';
  end if;
  if p_on is null then
    raise exception 'WK_INVALID_INPUT' using errcode = '22023';
  end if;
  if not exists (select 1 from public.organizations o where o.id = p_org_id) then
    raise exception 'WK_ORG_NOT_FOUND' using errcode = 'P0002';
  end if;
  if p_on then
    insert into public.org_volunteer_blocks (org_id, volunteer_id, side, created_by)
    values (p_org_id, v_uid, 'volunteer', v_uid) on conflict do nothing;
  else
    delete from public.org_volunteer_blocks b where b.org_id = p_org_id and b.volunteer_id = v_uid and b.side = 'volunteer';
  end if;
  return jsonb_build_object('org_id', p_org_id, 'blocked', p_on, 'changed', found);
end;
$$;

create function public.set_volunteer_block(p_org_id uuid, p_volunteer_id uuid, p_on boolean, p_reason text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid     uuid := auth.uid();
  v_changed boolean;
begin
  if v_uid is null then
    raise exception 'WK_AUTH_REQUIRED' using errcode = '28000';
  end if;
  if p_on is null then
    raise exception 'WK_INVALID_INPUT' using errcode = '22023';
  end if;
  perform public._assert_active(v_uid);
  if not public.is_org_admin(p_org_id) then
    raise exception 'WK_FORBIDDEN' using errcode = '42501';
  end if;
  if p_on then
    if coalesce(char_length(btrim(p_reason)), 0) not between 10 and 500 then
      raise exception 'WK_REASON_REQUIRED' using errcode = '22023';
    end if;
    -- Only someone who came to this organization, so that it cannot be used to find accounts; never its own staff.
    if not exists (select 1 from public.applications a where a.org_id = p_org_id and a.volunteer_id = p_volunteer_id)
       and not exists (select 1 from public.signups g where g.org_id = p_org_id and g.volunteer_id = p_volunteer_id)
       or exists (select 1 from public.org_members m where m.org_id = p_org_id and m.user_id = p_volunteer_id) then
      raise exception 'WK_USER_NOT_FOUND' using errcode = 'P0002';
    end if;
    insert into public.org_volunteer_blocks (org_id, volunteer_id, side, reason, created_by)
    values (p_org_id, p_volunteer_id, 'organization', btrim(p_reason), v_uid) on conflict do nothing;
  else
    delete from public.org_volunteer_blocks b where b.org_id = p_org_id and b.volunteer_id = p_volunteer_id and b.side = 'organization';
  end if;
  v_changed := found;
  if v_changed then
    insert into public.audit_logs (actor_id, org_id, action, entity_type, entity_id, details)
    values (v_uid, p_org_id, case when p_on then 'block' else 'unblock' end, 'org_volunteer_blocks', p_volunteer_id, '{}'::jsonb);
  end if;
  return jsonb_build_object('org_id', p_org_id, 'blocked', p_on, 'changed', v_changed);
end;
$$;

-- One trigger for offers, applications and sign-ups. Other functions and direct access cannot avoid it.
create function public.tg_enforce_blocks()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_table_name = 'offers' then
    if exists (select 1 from public.org_volunteer_blocks b where b.org_id = new.org_id and b.volunteer_id = new.volunteer_id and b.side = 'volunteer') then
      raise exception 'WK_VOLUNTEER_UNAVAILABLE' using errcode = 'P0001';
    end if;
    return new;
  end if;
  if exists (select 1 from public.org_volunteer_blocks b where b.org_id = new.org_id and b.volunteer_id = new.volunteer_id and b.side = 'organization') then
    -- The organization's own open offer is kept: accepting it inserts the place while the offer is still pending.
    if tg_table_name = 'signups' and exists (
      select 1 from public.offers f
      where f.shift_id = (to_jsonb(new) ->> 'shift_id')::uuid and f.volunteer_id = new.volunteer_id and f.status = 'pending' and f.expires_at > now()
    ) then
      return new;
    end if;
    raise exception 'WK_NOT_ACCEPTING' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger offers_blocks before insert on public.offers for each row execute function public.tg_enforce_blocks();
create trigger applications_blocks before insert on public.applications for each row execute function public.tg_enforce_blocks();
create trigger signups_blocks before insert on public.signups for each row execute function public.tg_enforce_blocks();

-- ---- 2. reports about a person ---------------------------------------------------------------------------------------
create table public.person_reports (
  id          uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.profiles (id) on delete restrict,
  subject_id  uuid not null references public.profiles (id) on delete restrict,
  org_id      uuid not null references public.organizations (id) on delete restrict,
  category    text not null check (category in ('safety', 'harassment', 'discrimination', 'dishonesty', 'other')),
  description text not null check (char_length(btrim(description)) between 20 and 2000),
  status      public.complaint_status not null default 'open',
  admin_note  text check (char_length(btrim(admin_note)) between 10 and 1000),
  handled_by  uuid references public.profiles (id) on delete set null,
  handled_at  timestamptz,
  created_at  timestamptz not null default now(),
  constraint person_reports_not_self check (reporter_id <> subject_id)
);
create index person_reports_status_idx on public.person_reports (status, created_at desc);
create index person_reports_reporter_idx on public.person_reports (reporter_id, created_at desc);
create unique index person_reports_open_idx on public.person_reports (reporter_id, subject_id) where status in ('open', 'in_review');
alter table public.person_reports enable row level security;
revoke all on table public.person_reports from public, anon, authenticated;
-- Not granted to clients: subject_id, admin_note, handled_by. Administrators use admin_person_reports().
grant select (id, reporter_id, org_id, category, description, status, created_at, handled_at) on public.person_reports to authenticated;
create policy person_reports_select on public.person_reports
  for select to authenticated using (reporter_id = (select auth.uid()));

create function public._connected_to_org(p_user uuid, p_org uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.org_members m where m.org_id = p_org and m.user_id = p_user)
      or exists (select 1 from public.applications a where a.org_id = p_org and a.volunteer_id = p_user)
      or exists (select 1 from public.signups g where g.org_id = p_org and g.volunteer_id = p_user);
$$;

create function public.submit_person_report(p_subject_id uuid, p_org_id uuid, p_category text, p_description text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_id  uuid;
begin
  if v_uid is null then
    raise exception 'WK_AUTH_REQUIRED' using errcode = '28000';
  end if;
  perform public._assert_active(v_uid);
  if p_category is null or p_category not in ('safety', 'harassment', 'discrimination', 'dishonesty', 'other')
     or coalesce(char_length(btrim(p_description)), 0) not between 20 and 2000 or p_subject_id = v_uid then
    raise exception 'WK_INVALID_INPUT' using errcode = '22023';
  end if;
  -- The same answer whether the person does not exist or is not connected.
  if not public._connected_to_org(v_uid, p_org_id) or not public._connected_to_org(p_subject_id, p_org_id) then
    raise exception 'WK_USER_NOT_FOUND' using errcode = 'P0002';
  end if;
  -- Serialize one reporter's reports, so that the limit holds.
  perform 1 from public.profiles p where p.id = v_uid for update;
  if (select count(*) from public.person_reports r where r.reporter_id = v_uid and r.status in ('open', 'in_review')) >= 5 then
    raise exception 'WK_TOO_MANY_COMPLAINTS' using errcode = 'P0001';
  end if;
  begin
    insert into public.person_reports (reporter_id, subject_id, org_id, category, description)
    values (v_uid, p_subject_id, p_org_id, p_category, btrim(p_description)) returning id into v_id;
  exception when unique_violation then
    raise exception 'WK_ALREADY_REPORTED' using errcode = '23505';
  end;
  perform public._notify(p.id, 'complaint_new', 'New report about a person', null, '/admin/safety')
  from public.profiles p where p.platform_role = 'platform_admin' and p.id <> p_subject_id;
  return v_id;
end;
$$;

create function public.admin_person_reports(p_status public.complaint_status default null, p_limit integer default 50)
returns table (
  report_id uuid, reporter_name text, subject_id uuid, subject_name text, org_id uuid, org_name text, category text,
  description text, status public.complaint_status, admin_note text, created_at timestamptz, handled_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_platform_admin() then
    raise exception 'WK_FORBIDDEN' using errcode = '42501';
  end if;
  return query
  select r.id, a.full_name, r.subject_id, b.full_name, o.id, o.name, r.category, r.description, r.status, r.admin_note, r.created_at, r.handled_at
  from public.person_reports r
  join public.profiles a on a.id = r.reporter_id
  join public.profiles b on b.id = r.subject_id
  join public.organizations o on o.id = r.org_id
  -- An administrator never sees a report about themselves.
  where r.subject_id <> auth.uid() and (p_status is null or r.status = p_status)
  order by r.created_at desc
  limit least(greatest(coalesce(p_limit, 50), 1), 100);
end;
$$;

create function public.admin_handle_person_report(p_report_id uuid, p_status public.complaint_status, p_note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_r public.person_reports%rowtype;
begin
  if auth.uid() is null then
    raise exception 'WK_AUTH_REQUIRED' using errcode = '28000';
  end if;
  if not public.is_platform_admin() then
    raise exception 'WK_FORBIDDEN' using errcode = '42501';
  end if;
  select * into v_r from public.person_reports r where r.id = p_report_id for update;
  if not found or v_r.subject_id = auth.uid() then
    raise exception 'WK_REPORT_NOT_FOUND' using errcode = 'P0002';
  end if;
  if v_r.reporter_id = auth.uid() then
    raise exception 'WK_CONFLICT_OF_INTEREST' using errcode = '42501';
  end if;
  if p_status is null or not (v_r.status = 'open' and p_status in ('in_review', 'resolved', 'dismissed') or v_r.status = 'in_review' and p_status in ('resolved', 'dismissed')) then
    raise exception 'WK_INVALID_TRANSITION' using errcode = 'P0001';
  end if;
  if p_status <> 'in_review' and coalesce(char_length(btrim(p_note)), 0) not between 10 and 1000 then
    raise exception 'WK_REASON_REQUIRED' using errcode = '22023';
  end if;
  update public.person_reports set status = p_status, admin_note = coalesce(nullif(btrim(p_note), ''), admin_note), handled_by = auth.uid(), handled_at = now() where id = p_report_id;
  insert into public.audit_logs (actor_id, org_id, action, entity_type, entity_id, details)
  values (auth.uid(), null, 'handle', 'person_reports', p_report_id, jsonb_build_object('status', p_status));
  perform public._notify(v_r.reporter_id, 'complaint_update', 'Your report was updated', 'Status: ' || replace(p_status::text, '_', ' '), '/me/complaints');
end;
$$;

-- ---- 3. appeals --------------------------------------------------------------------------------------------------------
create table public.appeals (
  id           uuid primary key default gen_random_uuid(),
  appellant_id uuid not null references public.profiles (id) on delete restrict,
  kind         text not null check (kind in ('account_suspension', 'organization_rejected', 'organization_suspended', 'feedback_hidden')),
  target_id    uuid not null,
  decided_on   timestamptz not null, -- when the appealed decision was made: one appeal per decision
  statement    text not null check (char_length(btrim(statement)) between 20 and 2000),
  status       text not null default 'open' check (status in ('open', 'accepted', 'declined')),
  answer       text check (char_length(btrim(answer)) between 10 and 1000),
  answered_by  uuid references public.profiles (id) on delete set null,
  answered_at  timestamptz,
  created_at   timestamptz not null default now(),
  constraint appeals_one_per_decision unique (kind, target_id, decided_on),
  constraint appeals_answered check ((status = 'open') = (answer is null) and (status = 'open') = (answered_at is null))
);
create index appeals_status_idx on public.appeals (status, created_at);
create index appeals_appellant_idx on public.appeals (appellant_id, created_at desc);
alter table public.appeals enable row level security;
revoke all on table public.appeals from public, anon, authenticated;
-- Not granted: answered_by.
grant select (id, appellant_id, kind, target_id, decided_on, statement, status, answer, answered_at, created_at) on public.appeals to authenticated;
create policy appeals_select on public.appeals
  for select to authenticated using (appellant_id = (select auth.uid()) or public.is_platform_admin());

-- When the decision that can be appealed was made, or null when there is none (any more).
create function public._appealable_since(p_kind text, p_target_id uuid)
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select case p_kind
    when 'account_suspension' then (select p.suspended_at from public.profiles p where p.id = p_target_id)
    when 'organization_rejected' then (select o.reviewed_at from public.organizations o where o.id = p_target_id and o.status = 'rejected')
    when 'organization_suspended' then (select o.reviewed_at from public.organizations o where o.id = p_target_id and o.status = 'suspended')
    when 'feedback_hidden' then (select f.moderated_at from public.feedback f where f.id = p_target_id and f.status = 'hidden')
  end;
$$;

create function public.submit_appeal(p_kind text, p_target_id uuid, p_statement text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := auth.uid();
  v_since timestamptz;
  v_mine  boolean;
  v_id    uuid;
begin
  if v_uid is null then
    raise exception 'WK_AUTH_REQUIRED' using errcode = '28000';
  end if;
  if coalesce(char_length(btrim(p_statement)), 0) not between 20 and 2000 then
    raise exception 'WK_INVALID_INPUT' using errcode = '22023';
  end if;
  v_mine := case p_kind
    when 'account_suspension' then p_target_id = v_uid
    when 'organization_rejected' then public.is_org_admin(p_target_id)
    when 'organization_suspended' then public.is_org_admin(p_target_id)
    when 'feedback_hidden' then exists (select 1 from public.feedback f where f.id = p_target_id and f.volunteer_id = v_uid)
    else false end;
  v_since := public._appealable_since(p_kind, p_target_id);
  -- The same answer for "not yours" and "nothing to appeal".
  if v_mine is not true or v_since is null then
    raise exception 'WK_NOTHING_TO_APPEAL' using errcode = 'P0002';
  end if;
  begin
    insert into public.appeals (appellant_id, kind, target_id, decided_on, statement)
    values (v_uid, p_kind, p_target_id, v_since, btrim(p_statement)) returning id into v_id;
  exception when unique_violation then
    raise exception 'WK_ALREADY_APPEALED' using errcode = '23505';
  end;
  perform public._notify(p.id, 'complaint_new', 'New appeal', null, '/admin/safety') from public.profiles p where p.platform_role = 'platform_admin';
  return v_id;
end;
$$;

create function public.decide_appeal(p_appeal_id uuid, p_accept boolean, p_answer text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_a   public.appeals%rowtype;
begin
  if v_uid is null then
    raise exception 'WK_AUTH_REQUIRED' using errcode = '28000';
  end if;
  if not public.is_platform_admin() then
    raise exception 'WK_FORBIDDEN' using errcode = '42501';
  end if;
  if p_accept is null or coalesce(char_length(btrim(p_answer)), 0) not between 10 and 1000 then
    raise exception 'WK_REASON_REQUIRED' using errcode = '22023';
  end if;
  select * into v_a from public.appeals a where a.id = p_appeal_id for update;
  if not found then
    raise exception 'WK_APPEAL_NOT_FOUND' using errcode = 'P0002';
  end if;
  if v_a.status <> 'open' then
    raise exception 'WK_INVALID_STATE' using errcode = 'P0001';
  end if;
  if v_a.appellant_id = v_uid
     or v_a.kind like 'organization%' and exists (select 1 from public.org_members m where m.org_id = v_a.target_id and m.user_id = v_uid)
     or v_a.kind = 'feedback_hidden' and exists (select 1 from public.feedback f join public.org_members m on m.org_id = f.org_id where f.id = v_a.target_id and m.user_id = v_uid) then
    raise exception 'WK_CONFLICT_OF_INTEREST' using errcode = '42501';
  end if;

  if p_accept then
    -- Lock the target, then make sure that this decision is still in force.
    perform 1 from public.profiles p where v_a.kind = 'account_suspension' and p.id = v_a.target_id for update;
    perform 1 from public.organizations o where v_a.kind like 'organization%' and o.id = v_a.target_id for update;
    perform 1 from public.feedback f where v_a.kind = 'feedback_hidden' and f.id = v_a.target_id for update;
    if public._appealable_since(v_a.kind, v_a.target_id) is distinct from v_a.decided_on then
      raise exception 'WK_APPEAL_OUTDATED' using errcode = 'P0001';
    end if;
    if v_a.kind = 'account_suspension' then
      update public.profiles set suspended_at = null where id = v_a.target_id;
    elsif v_a.kind = 'organization_rejected' then
      -- Back to the queue: an accepted appeal is not an approval.
      update public.organizations set status = 'pending', status_reason = null, reviewed_by = v_uid, reviewed_at = now() where id = v_a.target_id;
    elsif v_a.kind = 'organization_suspended' then
      update public.organizations set status = 'verified', status_reason = null, reviewed_by = v_uid, reviewed_at = now() where id = v_a.target_id;
    else
      update public.feedback set status = 'published', moderated_by = v_uid, moderated_at = now(), moderation_reason = null where id = v_a.target_id;
    end if;
  end if;

  update public.appeals set status = case when p_accept then 'accepted' else 'declined' end, answer = btrim(p_answer), answered_by = v_uid, answered_at = now() where id = p_appeal_id;
  insert into public.audit_logs (actor_id, org_id, action, entity_type, entity_id, details)
  values (v_uid, null, case when p_accept then 'accept_appeal' else 'decline_appeal' end, 'appeals', p_appeal_id, jsonb_build_object('kind', v_a.kind, 'target_id', v_a.target_id));
  perform public._notify(v_a.appellant_id, 'account_status', case when p_accept then 'Your appeal was accepted' else 'Your appeal was declined' end, left(btrim(p_answer), 500), '/me/complaints');
  return jsonb_build_object('appeal_id', p_appeal_id, 'accepted', p_accept);
end;
$$;

revoke execute on function public._connected_to_org(uuid, uuid), public._appealable_since(text, uuid), public.tg_enforce_blocks() from public, anon, authenticated;
revoke execute on function
  public.set_org_block(uuid, boolean), public.set_volunteer_block(uuid, uuid, boolean, text), public.submit_person_report(uuid, uuid, text, text),
  public.admin_person_reports(public.complaint_status, integer), public.admin_handle_person_report(uuid, public.complaint_status, text),
  public.submit_appeal(text, uuid, text), public.decide_appeal(uuid, boolean, text)
  from public, anon, authenticated;
grant execute on function
  public.set_org_block(uuid, boolean), public.set_volunteer_block(uuid, uuid, boolean, text), public.submit_person_report(uuid, uuid, text, text),
  public.admin_person_reports(public.complaint_status, integer), public.admin_handle_person_report(uuid, public.complaint_status, text),
  public.submit_appeal(text, uuid, text), public.decide_appeal(uuid, boolean, text)
  to authenticated;
