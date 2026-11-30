-- ====================================================================================================
-- ROLLBACK for wk22. NOT APPLIED. Removes blocking, person reports and appeals. No other row changes.
-- It REFUSES to run while a report or an appeal exists, because that would destroy safety records. Blocks are lost.
-- ====================================================================================================

do $$
begin
  if exists (select 1 from public.person_reports) or exists (select 1 from public.appeals) then
    raise exception 'WK22_ROLLBACK_BLOCKED: reports or appeals exist';
  end if;
end;
$$;

drop trigger offers_blocks on public.offers;
drop trigger applications_blocks on public.applications;
drop trigger signups_blocks on public.signups;
drop function public.tg_enforce_blocks();
drop function public.decide_appeal(uuid, boolean, text);
drop function public.submit_appeal(text, uuid, text);
drop function public._appealable_since(text, uuid);
drop table public.appeals;
drop function public.admin_handle_person_report(uuid, public.complaint_status, text);
drop function public.admin_person_reports(public.complaint_status, integer);
drop function public.submit_person_report(uuid, uuid, text, text);
drop function public._connected_to_org(uuid, uuid);
drop table public.person_reports;
drop function public.set_volunteer_block(uuid, uuid, boolean, text);
drop function public.set_org_block(uuid, boolean);
drop table public.org_volunteer_blocks;
