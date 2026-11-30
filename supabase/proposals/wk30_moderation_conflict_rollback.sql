-- Rollback of wk30 (NOT APPLIED). Stops if escalations exist: they are records of moderation and need an owner decision first.
do $$
begin
  if exists (select 1 from public.moderation_escalations) then
    raise exception 'wk30 rollback stopped: escalations exist; export and decide first';
  end if;
end;
$$;
drop trigger if exists complaints_conflict on public.complaints;
drop trigger if exists opportunities_conflict on public.opportunities;
drop trigger if exists feedback_conflict on public.feedback;
drop function if exists public.escalate_moderation(text, uuid, text);
drop function if exists public.tg_moderation_conflict();
drop function if exists public._independent_admins(text, uuid);
drop function if exists public._moderation_involved(uuid, text, uuid);
drop table if exists public.moderation_escalations;
