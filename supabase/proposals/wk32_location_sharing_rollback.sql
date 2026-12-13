-- Rollback of wk32 (NOT APPLIED). Removes location sharing entirely; shared positions are deleted with the table.
drop function if exists public.purge_expired_location_shares();
drop function if exists public.shift_live_locations(uuid);
drop function if exists public.applicant_location_areas(uuid);
drop function if exists public.location_availability_areas();
drop function if exists public.set_location_share_status(public.location_share_status);
drop function if exists public.update_location_share(double precision, double precision, integer);
drop function if exists public.start_location_share(public.location_audience, integer, double precision, double precision, integer, uuid);
drop table if exists public.location_shares;
drop type if exists public.location_share_status;
drop type if exists public.location_audience;
