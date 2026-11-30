-- ====================================================================================================
-- ROLLBACK for wk23. NOT APPLIED. Comments and first names become PUBLIC AGAIN. Restores the definitions from wk06.
-- ====================================================================================================

drop trigger notifications_no_review on public.notifications;
drop function public.tg_no_review_notification();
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
    and (o.status = 'verified' or public.is_org_member(o.id) or public.is_platform_admin())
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
         (select round(avg(f.rating), 1) from public.feedback f where f.org_id = o.id and f.status = 'published'),
         (select count(*) from public.feedback f where f.org_id = o.id and f.status = 'published'),
         count(*) over ()
  from public.organizations o
  where o.status = 'verified'
    and (nullif(btrim(p_query), '') is null or o.name ilike '%' || btrim(p_query) || '%' or o.description ilike '%' || btrim(p_query) || '%')
    and (p_country_code is null or o.country_code = upper(btrim(p_country_code)))
    and (p_cause is null or o.cause = p_cause)
    and (p_org_type is null or o.org_type = p_org_type)
  order by o.name
  limit least(greatest(coalesce(p_limit, 24), 1), 50)
  offset greatest(coalesce(p_offset, 0), 0);
$$;

drop function public.org_rating(uuid);
drop function public._org_rating(uuid);
