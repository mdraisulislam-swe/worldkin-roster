-- ROLLBACK for wk26. NOT APPLIED. DELETES all donation requests and shared contacts. Donor choices (wk25) stay.
drop function public.my_donor_contacts(uuid);
drop function public.my_donor_inbox();
drop function public.close_donor_request(uuid);
drop function public.respond_donor_request(uuid, boolean, text);
drop function public.create_donor_request(text, text, text, date);
drop function public.donor_count(text, text);
drop function public._donors(text, text, uuid);
drop trigger donor_availability_off on public.donor_availability;
drop trigger donor_availability_deleted on public.donor_availability;
drop function public.tg_donor_off();
drop table public.donor_matches;
drop table public.donor_requests;
drop function public.tg_donor_request_closed();
drop function public._donor_expire();
drop function public._donor_today();
