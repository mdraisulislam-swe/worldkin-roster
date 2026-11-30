-- Rollback of wk31 (NOT APPLIED). Gives the app back the existing function; no data is touched.
grant execute on function public.review_organization(uuid, public.org_status, text) to authenticated;
drop function if exists public.review_organization_seen(uuid, public.org_status, text, timestamptz, timestamptz);
