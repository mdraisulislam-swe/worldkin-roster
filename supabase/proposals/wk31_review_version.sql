-- ====================================================================================================
-- PROPOSAL wk31: an organization is approved only as the administrator saw it (M02a, option A, 2026-11-30)
-- STATUS: NOT APPLIED. Needs the owner's explicit approval before it is copied into supabase/migrations.
-- Rollback: supabase/proposals/wk31_review_version_rollback.sql
-- Test cases for Final QA: supabase/tests/local-pglite/wk31_proposal_tests.mjs
--
--  review_organization_seen(): the screen sends updated_at of the organization and of its private details, as shown. Both rows
--  are locked and compared; if either changed, WK_REVIEW_CHANGED. Then the existing review_organization() decides, with all its
--  rules. That function is NOT redefined (wk21 does that); the app only loses the right to call it directly.
--  Compared for Verify and Reinstate only: an organization must not be able to avoid a rejection or suspension by editing.
--  Apply it together with its screen, and after wk21 if wk21 is applied (a later grant in another file would reopen the door).
-- Existing decisions and audit entries are not touched. Changes after an approval are not covered.
-- ====================================================================================================

create function public.review_organization_seen(
  p_org_id uuid, p_decision public.org_status, p_reason text, p_seen_org timestamptz, p_seen_private timestamptz)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org     timestamptz;
  v_private timestamptz;
begin
  if auth.uid() is null then
    raise exception 'WK_AUTH_REQUIRED' using errcode = '28000';
  end if;
  if not public.is_platform_admin() then
    raise exception 'WK_FORBIDDEN' using errcode = '42501';
  end if;
  if p_decision = 'verified' then
    -- The organization first, as in review_organization; a first row of private details also waits for this lock.
    select o.updated_at into v_org from public.organizations o where o.id = p_org_id for update;
    if not found then
      raise exception 'WK_ORG_NOT_FOUND' using errcode = 'P0002';
    end if;
    select d.updated_at into v_private from public.organization_private d where d.org_id = p_org_id for update;
    if p_seen_org is null or v_org is distinct from p_seen_org or v_private is distinct from p_seen_private then
      raise exception 'WK_REVIEW_CHANGED' using errcode = 'P0001';
    end if;
  end if;
  return public.review_organization(p_org_id, p_decision, p_reason);
end;
$$;

revoke execute on function public.review_organization_seen(uuid, public.org_status, text, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.review_organization_seen(uuid, public.org_status, text, timestamptz, timestamptz) to authenticated;
revoke execute on function public.review_organization(uuid, public.org_status, text) from authenticated;
