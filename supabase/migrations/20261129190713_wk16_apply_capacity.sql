-- wk16: server-side capacity check in apply_to_opportunity (rollback: supabase/proposals/wk16_apply_capacity_rollback.sql)
create or replace function public.apply_to_opportunity(p_opportunity_id uuid, p_message text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid      uuid := auth.uid();
  v_op       public.opportunities%rowtype;
  v_org      text;
  v_existing public.applications%rowtype;
  v_app      public.applications%rowtype;
begin
  if v_uid is null then
    raise exception 'WK_AUTH_REQUIRED' using errcode = '28000';
  end if;
  perform 1 from public.profiles p where p.id = v_uid for no key update;
  perform public._assert_active(v_uid);

  select * into v_op from public.opportunities op where op.id = p_opportunity_id;
  if not found then
    raise exception 'WK_OPPORTUNITY_NOT_FOUND' using errcode = 'P0002';
  end if;
  select o.status::text into v_org from public.organizations o where o.id = v_op.org_id;
  if v_org <> 'verified' or v_op.status <> 'published' then
    raise exception 'WK_OPPORTUNITY_CLOSED' using errcode = 'P0001';
  end if;
  if v_op.selection_mode <> 'application' then
    raise exception 'WK_APPLICATION_NOT_REQUIRED' using errcode = 'P0001';
  end if;
  if v_op.application_deadline is not null and v_op.application_deadline <= now() then
    raise exception 'WK_APPLICATION_DEADLINE_PASSED' using errcode = 'P0001';
  end if;
  if public.is_org_member(v_op.org_id) then
    raise exception 'WK_CONFLICT_OF_INTEREST' using errcode = '42501';
  end if;
  if v_op.requires_skill_match and not exists (
       select 1 from public.profiles p
       cross join lateral unnest(p.skills) as have(skill)
       cross join lateral unnest(v_op.skills_wanted) as want(skill)
       where p.id = v_uid and lower(btrim(have.skill)) = lower(btrim(want.skill))) then
    raise exception 'WK_NOT_ELIGIBLE' using errcode = 'P0001';
  end if;

  -- Idempotent: a retry (or second tab) returns the existing active application.
  select * into v_existing from public.applications a
  where a.volunteer_id = v_uid and a.opportunity_id = p_opportunity_id
    and a.status in ('submitted', 'under_review', 'selected');
  if found then
    return jsonb_build_object('application_id', v_existing.id, 'status', v_existing.status, 'replayed', true);
  end if;

  -- wk16: nothing to apply for when every upcoming scheduled shift is full, waitlist included.
  -- Share-lock the upcoming shifts first (ordered by id; same profile -> shift order as _join_shift_core) so
  -- a join / accept / cancel in flight on them finishes before we count, and none can start until we commit.
  -- FOR SHARE does not block other applicants, who take the same shared lock.
  perform 1 from public.shifts s
  where s.opportunity_id = v_op.id and s.status = 'scheduled' and s.starts_at > now()
  order by s.id for share;
  if exists (select 1 from public.shifts s
             where s.opportunity_id = v_op.id and s.status = 'scheduled' and s.starts_at > now())
     and not exists (
       select 1 from public.shifts s
       where s.opportunity_id = v_op.id and s.status = 'scheduled' and s.starts_at > now()
         and ((select count(*) from public.signups g where g.shift_id = s.id and g.status = 'confirmed') < s.capacity
           or (select count(*) from public.signups g where g.shift_id = s.id and g.status = 'waitlisted') < s.waitlist_limit)) then
    raise exception 'WK_OPPORTUNITY_FULL' using errcode = 'P0001';
  end if;
  begin
    insert into public.applications (opportunity_id, org_id, volunteer_id, message)
    values (p_opportunity_id, v_op.org_id, v_uid, nullif(btrim(p_message), ''))
    returning * into v_app;
  exception
    when unique_violation then
      raise exception 'WK_ALREADY_APPLIED' using errcode = '23505';
    when check_violation then
      raise exception 'WK_INVALID_INPUT' using errcode = '22023';
  end;

  perform public._notify_org_admins(v_op.org_id, 'application_new', 'New application: ' || v_op.title,
    'A volunteer applied. Review it in Applicants.', '/org/' || v_op.org_id || '/applications');
  return jsonb_build_object('application_id', v_app.id, 'status', v_app.status, 'replayed', false);
end;
$$;
