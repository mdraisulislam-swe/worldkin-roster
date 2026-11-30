-- ====================================================================================================
-- ROLLBACK for wk19 (administrator MFA enforcement). NOT APPLIED. Restores the definition from wk02; no row changes.
-- Also the last step of recovery when every authenticator is lost: run by the owner in the Supabase SQL editor, whose
-- own account has MFA. Administrators then need only their password again, so enrol and re-apply soon.
-- ====================================================================================================

create or replace function public.is_platform_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = (select auth.uid())
      and p.platform_role = 'platform_admin'
  );
$$;
