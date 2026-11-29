-- Rollback for PROPOSAL wk13 (not applied). Drops only the three added columns (their grants go with them).
alter table public.opportunities   drop column if exists banner_url;
alter table public.organizations   drop column if exists cover_url;
alter table public.profile_private drop column if exists blood_group;
