-- ====================================================================================================
-- PROPOSAL wk19 (A1c): platform administrator powers require a code-verified session (aal2)
-- STATUS: NOT APPLIED. Needs the owner's explicit approval before it is copied into supabase/migrations.
-- Rollback: supabase/proposals/wk19_admin_mfa_enforcement_rollback.sql (restores the wk02 definition)
-- Tested locally only (PGlite): supabase/tests/local-pglite/wk19_proposal_tests.mjs
--
-- ORDER. Applying this too early locks the only administrator out of the app:
--   1. the app with the code step (AdminCodeGate) is live on Production;
--   2. every platform administrator has TWO verified authenticator apps and has signed in with a code;
--   3. then apply. Step 2 is checked below: the migration refuses to run otherwise. Step 1 cannot be checked here.
--
-- Every administrator power in the database goes through is_platform_admin(), so this one function covers all of them.
-- People who are not platform administrators are not affected: for them it was and stays false.
-- An administrator with only a password keeps their own profile, records and organization memberships.
-- 'aal2' is written by Supabase Auth only after a correct code; a started, wrong or expired challenge does not change it.
-- The expiry is checked by the API; it is repeated here so that a token without a future expiry is never enough.
-- NOT COVERED: a token already issued at aal2 works until it expires, also after sign-out or removing the factor.
-- RECOVERY: second authenticator; else the owner removes the factors in the Supabase dashboard, signs in and enrols again
-- at once (the code page stays reachable). The rollback is the last resort.
-- ====================================================================================================

do $$
begin
  if exists (
    select 1
    from public.profiles p
    where p.platform_role = 'platform_admin'
      and (select count(*) from auth.mfa_factors f
           where f.user_id = p.id and f.status::text = 'verified' and f.factor_type::text = 'totp') < 2
  ) or not exists (select 1 from public.profiles p where p.platform_role = 'platform_admin') then
    raise exception 'WK19_NOT_READY: every platform administrator needs two verified authenticator apps first';
  end if;
end;
$$;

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
      -- wk19: a password-only session has no administrator power.
      and coalesce((select auth.jwt()) ->> 'aal', '') = 'aal2'
      and case when jsonb_typeof((select auth.jwt()) -> 'exp') = 'number'
               then ((select auth.jwt()) ->> 'exp')::numeric > extract(epoch from now())
               else false end
  );
$$;
