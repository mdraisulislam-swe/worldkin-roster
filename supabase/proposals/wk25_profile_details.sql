-- ====================================================================================================
-- PROPOSAL wk25: volunteer profile details, optional blood group, voluntary donor availability
-- STATUS: NOT APPLIED. Needs the owner's explicit approval before it is copied into supabase/migrations.
-- Rollback: supabase/proposals/wk25_profile_details_rollback.sql
-- Tested locally only (PGlite): supabase/tests/local-pglite/wk25_proposal_tests.mjs
-- Replaces the blood group part of wk13, which must not be applied as it is.
--
--  1. volunteer_details: everything optional, readable and writable by the person only. Not by administrators.
--  2. Two switches decide what an organization sees while the person has an ACTIVE application there: background (work and
--     study) and blood group. Both start as 'private'. Location below country level and donor status are never shown.
--  3. donor_availability: a separate, voluntary choice. A blood group never makes anyone a donor. Turning on needs a known
--     blood group, a district (Bangladesh only for now) and the person's own 18+ statement, and records when it was agreed; turning off always works. Removing the blood group or the
--     location, or a suspension, ends it. NOBODY ELSE CAN READ IT: there is no search yet.
--  4. A new country clears the dependent location.
-- A blood group is what the person wrote. It is not checked and says nothing about being able to donate.
-- ====================================================================================================

create table public.volunteer_details (
  user_id           uuid primary key default auth.uid() references public.profiles (id) on delete cascade,
  region            text check (char_length(btrim(region)) between 1 and 80),
  district          text check (char_length(btrim(district)) between 1 and 80),
  area              text check (char_length(btrim(area)) between 1 and 80),
  employment_status text check (employment_status in ('student', 'employed', 'self_employed', 'entrepreneur', 'freelancer', 'unemployed')),
  institution       text check (char_length(btrim(institution)) between 1 and 160),
  department        text check (char_length(btrim(department)) between 1 and 120),
  program           text check (char_length(btrim(program)) between 1 and 120),
  study_level       text check (char_length(btrim(study_level)) between 1 and 60),
  job_title         text check (char_length(btrim(job_title)) between 1 and 120),
  industry          text check (char_length(btrim(industry)) between 1 and 120),
  workplace         text check (char_length(btrim(workplace)) between 1 and 160),
  blood_group       text check (blood_group in ('A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-', 'unknown')),
  show_background   text not null default 'private' check (show_background in ('private', 'organizations')),
  show_blood_group  text not null default 'private' check (show_blood_group in ('private', 'organizations')),
  updated_at        timestamptz not null default now(),
  constraint volunteer_details_place check ((district is null or region is not null) and (area is null or region is not null))
);
create trigger volunteer_details_set_updated_at before update on public.volunteer_details for each row execute function public.tg_set_updated_at();
alter table public.volunteer_details enable row level security;
revoke all on table public.volunteer_details from public, anon, authenticated;
grant select on public.volunteer_details to authenticated;
grant insert (user_id, region, district, area, employment_status, institution, department, program, study_level, job_title, industry, workplace, blood_group, show_background, show_blood_group),
      update (region, district, area, employment_status, institution, department, program, study_level, job_title, industry, workplace, blood_group, show_background, show_blood_group)
  on public.volunteer_details to authenticated;
create policy volunteer_details_own on public.volunteer_details for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create table public.donor_availability (
  user_id    uuid primary key references public.profiles (id) on delete cascade,
  available  boolean not null default false,
  agreed_at  timestamptz, -- also when the person stated to be 18 or over
  updated_at timestamptz not null default now(),
  constraint donor_availability_agreed check (not available or agreed_at is not null)
);
alter table public.donor_availability enable row level security;
revoke all on table public.donor_availability from public, anon, authenticated;
grant select on public.donor_availability to authenticated;
create policy donor_availability_own on public.donor_availability for select to authenticated using (user_id = (select auth.uid()));

create function public.set_donor_available(p_on boolean, p_adult boolean default false)
returns boolean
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
  if p_on then
    perform public._assert_active(v_uid);
    if p_adult is not true then
      raise exception 'WK_DONOR_ADULT' using errcode = 'P0001';
    end if;
    -- Locked, so that it cannot change between this check and the insert.
    perform 1 from public.volunteer_details d join public.profiles p on p.id = d.user_id
    where d.user_id = v_uid and d.blood_group is not null and d.blood_group <> 'unknown' and d.district ~ '^BD-[0-9]{2}$' and p.country_code = 'BD'
    for update of d;
    if not found then
      raise exception 'WK_DONOR_INCOMPLETE' using errcode = 'P0001';
    end if;
  end if;
  insert into public.donor_availability as a (user_id, available, agreed_at) values (v_uid, p_on, case when p_on then now() end)
  on conflict (user_id) do update set available = excluded.available, updated_at = now(),
    agreed_at = case when excluded.available and not a.available then now() when excluded.available then a.agreed_at end;
  return p_on;
end;
$$;

create function public.tg_volunteer_details_donor()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' or new.blood_group is null or new.blood_group = 'unknown' or new.district is null then
    update public.donor_availability a set available = false, agreed_at = null, updated_at = now() where a.user_id = old.user_id and a.available;
  end if;
  return null;
end;
$$;
create trigger volunteer_details_donor after update or delete on public.volunteer_details for each row execute function public.tg_volunteer_details_donor();

create function public.tg_profile_place()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.country_code is distinct from old.country_code then
    update public.volunteer_details d set region = null, district = null, area = null where d.user_id = new.id and d.region is not null;
  end if;
  if new.suspended_at is not null and old.suspended_at is null then
    update public.donor_availability a set available = false, agreed_at = null, updated_at = now() where a.user_id = new.id and a.available;
  end if;
  return null;
end;
$$;
create trigger profiles_place after update of country_code, suspended_at on public.profiles for each row execute function public.tg_profile_place();

-- What the staff of one organization may see about one applicant, chosen by the applicant.
create function public.applicant_background(p_application_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_strip_nulls(
    case when d.show_background = 'organizations' then jsonb_build_object('employment_status', d.employment_status, 'institution', d.institution,
      'department', d.department, 'program', d.program, 'study_level', d.study_level, 'job_title', d.job_title, 'industry', d.industry, 'workplace', d.workplace)
    else '{}'::jsonb end
    || case when d.show_blood_group = 'organizations' and d.blood_group <> 'unknown' then jsonb_build_object('blood_group', d.blood_group) else '{}'::jsonb end)
  from public.applications a
  join public.organizations o on o.id = a.org_id
  join public.volunteer_details d on d.user_id = a.volunteer_id
  where a.id = p_application_id and a.status in ('submitted', 'under_review', 'selected') and o.status = 'verified' and public.is_org_member(a.org_id);
$$;

revoke execute on function public.set_donor_available(boolean, boolean), public.applicant_background(uuid), public.tg_volunteer_details_donor(), public.tg_profile_place() from public, anon, authenticated;
grant execute on function public.set_donor_available(boolean, boolean), public.applicant_background(uuid) to authenticated;
