-- ====================================================================================================
-- PROPOSAL wk23: private reviews
-- STATUS: NOT APPLIED. Needs the owner's explicit approval before it is copied into supabase/migrations.
-- Rollback: supabase/proposals/wk23_private_reviews_rollback.sql
-- Tested locally only (PGlite): supabase/tests/local-pglite/wk23_proposal_tests.mjs
--
-- Owner decision 2026-11-30: review comments stay private.
--  1. The public sees an average and a number of reviewers, and only from five different people on.
--  2. Each person counts once (their first published review), so that nobody reaches the minimum alone.
--  3. The result changes only when five more people have reviewed. One new review never changes it, so an organization cannot
--     tell from the average who wrote what.
--  4. Comments, names and single ratings: the author and platform administrators only. Organizations get none.
--  5. No notification about a new review, because its time and its rating named the reviewer.
-- No review is changed or deleted. Signatures stay the same, so an app that is not updated yet shows "No feedback".
-- Old "New volunteer feedback" notifications keep the rating they already showed. To remove it, if the owner wants:
--   update public.notifications set body = null where kind = 'feedback_new';
-- Uses a trigger for 5 because wk17 redefines submit_feedback(). Independent of wk17-wk22.
-- ====================================================================================================

create function public._org_rating(p_org_id uuid)
returns table (average numeric, reviewers bigint)
language sql
stable
security definer
set search_path = ''
as $$
  with first_reviews as (
    select distinct on (f.volunteer_id) f.volunteer_id, f.rating, f.created_at, f.id
    from public.feedback f
    where f.org_id = p_org_id and f.status = 'published'
    order by f.volunteer_id, f.created_at, f.id
  ), counted as (
    select x.rating from (
      select r.rating, row_number() over (order by r.created_at, r.id) as n, (count(*) over () / 5) * 5 as full_groups
      from first_reviews r
    ) x where x.n <= x.full_groups
  )
  select round(avg(c.rating), 1), count(*) from counted c;
$$;

create function public.org_rating(p_org_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('average', r.average, 'reviewers', r.reviewers)
  from public.organizations o cross join lateral public._org_rating(o.id) r
  where o.id = p_org_id and (o.status = 'verified' or public.is_org_member(o.id) or public.is_platform_admin());
$$;

create or replace function public.org_feedback(p_org_id uuid, p_limit integer default 20, p_offset integer default 0)
returns table (
  feedback_id uuid, rating smallint, comment text, created_at timestamptz, reviewer_first_name text,
  opportunity_title text, average_rating numeric, total_count bigint
)
language sql
stable
security definer
set search_path = ''
as $$
  select f.id, f.rating, f.comment, f.created_at, split_part(btrim(p.full_name), ' ', 1), op.title,
         round(avg(f.rating) over (), 1), count(*) over ()
  from public.feedback f
  join public.profiles p on p.id = f.volunteer_id
  join public.opportunities op on op.id = f.opportunity_id
  join public.organizations o on o.id = f.org_id
  where f.org_id = p_org_id and f.status = 'published'
    -- wk23: comments and names are private; only platform administrators read them.
    and public.is_platform_admin()
  order by f.created_at desc
  limit least(greatest(coalesce(p_limit, 20), 1), 50)
  offset greatest(coalesce(p_offset, 0), 0);
$$;

create or replace function public.list_organizations(
  p_query text default null, p_country_code text default null, p_cause public.cause_category default null,
  p_org_type public.org_type default null, p_limit integer default 24, p_offset integer default 0)
returns table (
  id uuid, name text, slug text, description text, cause public.cause_category, org_type public.org_type,
  country_code text, city text, website text, logo_url text, published_opportunities bigint,
  average_rating numeric, review_count bigint, total_count bigint
)
language sql
stable
security definer
set search_path = ''
as $$
  select o.id, o.name, o.slug, o.description, o.cause, o.org_type, o.country_code, o.city, o.website, o.logo_url,
         (select count(*) from public.opportunities op where op.org_id = o.id and op.status = 'published'
            and (not op.is_sensitive or (select auth.uid()) is not null)),
         r.average, r.reviewers,
         count(*) over ()
  from public.organizations o
  cross join lateral public._org_rating(o.id) r
  where o.status = 'verified'
    and (nullif(btrim(p_query), '') is null or o.name ilike '%' || btrim(p_query) || '%' or o.description ilike '%' || btrim(p_query) || '%')
    and (p_country_code is null or o.country_code = upper(btrim(p_country_code)))
    and (p_cause is null or o.cause = p_cause)
    and (p_org_type is null or o.org_type = p_org_type)
  order by o.name
  limit least(greatest(coalesce(p_limit, 24), 1), 50)
  offset greatest(coalesce(p_offset, 0), 0);
$$;

create function public.tg_no_review_notification()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  return null;
end;
$$;
create trigger notifications_no_review before insert on public.notifications
  for each row when (new.kind = 'feedback_new') execute function public.tg_no_review_notification();

revoke execute on function public._org_rating(uuid), public.tg_no_review_notification() from public, anon, authenticated;
revoke execute on function public.org_rating(uuid) from public;
grant execute on function public.org_rating(uuid) to anon, authenticated;
