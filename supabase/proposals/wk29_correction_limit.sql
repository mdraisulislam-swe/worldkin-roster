-- ====================================================================================================
-- PROPOSAL wk29: administrator corrections follow the same hours rules (owner decision 2026-11-30)
-- STATUS: NOT APPLIED. Needs the owner's explicit approval before it is copied into supabase/migrations.
-- NEEDS wk17 and wk28, in any order before it. Neither of them is changed.
-- Rollback: supabase/proposals/wk29_correction_limit_rollback.sql
-- Test cases for Final QA: supabase/tests/local-pglite/wk29_proposal_tests.mjs
--
--  1. With work marks: corrected hours are never above the recorded time (completed minus started, rounded down).
--  2. Without both marks (records made before wk28): never above the hours first verified. Lowering, and putting back what was
--     first verified, stay possible. New records without marks are refused by wk28, also for administrators.
--  3. The mutual rule works in both directions, for confirmations and corrections alike. If one person ever confirmed OR
--     corrected the hours of the other, then the other cannot confirm or raise the hours of the first. Lowering stays possible.
--  4. No correction without its reason and evidence. wk17 checks both first; this is checked again when saving ends.
-- Existing records, corrections and audit entries are not touched.
-- ====================================================================================================

do $$
begin
  if to_regclass('public.attendance_corrections') is null or to_regclass('public.work_marks') is null then
    raise exception 'wk29 needs wk17 and wk28 first';
  end if;
end;
$$;

create function public.tg_correction_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_start timestamptz;
  v_done  timestamptz;
  v_max   numeric;
begin
  select c.marked_at into v_start from public.work_marks c where c.signup_id = new.signup_id and c.kind = 'started';
  select c.marked_at into v_done from public.work_marks c where c.signup_id = new.signup_id and c.kind = 'completed';
  if v_start is not null and v_done is not null then
    v_max := trunc((extract(epoch from (v_done - v_start)) / 3600.0)::numeric, 2);
    if new.hours_after > v_max then
      raise exception 'WK_HOURS_EXCEED_RECORDED' using errcode = '22023', detail = format('recorded %s', v_max);
    end if;
  else
    select r.hours into v_max from public.participation_records r where r.id = new.participation_id;
    if v_max is null or new.hours_after > v_max then
      raise exception 'WK_WORK_TIME_MISSING' using errcode = 'P0001', detail = format('first verified %s', v_max);
    end if;
  end if;
  -- The same lock as in wk28: one at a time for a pair of people.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
    least(new.volunteer_id, new.corrected_by)::text || greatest(new.volunteer_id, new.corrected_by)::text, 28));
  if new.hours_delta > 0 and (
       exists (select 1 from public.participation_records r where r.volunteer_id = new.corrected_by and r.verified_by = new.volunteer_id)
       or exists (select 1 from public.attendance_corrections c where c.volunteer_id = new.corrected_by and c.corrected_by = new.volunteer_id)) then
    raise exception 'WK_RECIPROCAL_VERIFICATION' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger attendance_corrections_limit before insert on public.attendance_corrections
  for each row execute function public.tg_correction_limit();

-- wk28 already looks at confirmations when hours are confirmed; this adds the corrections.
create function public.tg_no_reverse_of_correction()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
    least(new.volunteer_id, new.verified_by)::text || greatest(new.volunteer_id, new.verified_by)::text, 28));
  if exists (select 1 from public.attendance_corrections c where c.volunteer_id = new.verified_by and c.corrected_by = new.volunteer_id) then
    raise exception 'WK_RECIPROCAL_VERIFICATION' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger participation_no_reverse_of_correction before insert on public.participation_records
  for each row execute function public.tg_no_reverse_of_correction();

create function public.tg_correction_has_note()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.attendance_correction_notes n where n.correction_id = new.id) then
    raise exception 'WK_EVIDENCE_REQUIRED' using errcode = '22023';
  end if;
  return null;
end;
$$;
create constraint trigger attendance_corrections_note after insert on public.attendance_corrections
  deferrable initially deferred for each row execute function public.tg_correction_has_note();

revoke execute on function public.tg_correction_limit(), public.tg_no_reverse_of_correction(), public.tg_correction_has_note() from public, anon, authenticated;
