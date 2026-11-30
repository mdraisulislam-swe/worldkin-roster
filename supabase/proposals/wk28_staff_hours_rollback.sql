-- Rollback of wk28 (NOT APPLIED). Stops if work times were recorded: they are evidence and need an owner decision first.
do $$
begin
  if exists (select 1 from public.work_marks) then
    raise exception 'wk28 rollback stopped: work times exist; export and decide first';
  end if;
end;
$$;
drop trigger if exists participation_independent on public.participation_records;
drop trigger if exists signups_no_staff on public.signups;
drop function if exists public.tg_independent_hours();
drop function if exists public.tg_no_staff_signup();
drop function if exists public.mark_work_completed(uuid);
drop function if exists public.mark_work_started(uuid);
drop function if exists public._mark_work(uuid, text);
drop table if exists public.work_marks;
