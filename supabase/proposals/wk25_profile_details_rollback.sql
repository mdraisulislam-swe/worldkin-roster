-- ROLLBACK for wk25. NOT APPLIED. DELETES the details and donor choices people entered; nothing else changes.
drop function public.applicant_background(uuid);
drop trigger profiles_place on public.profiles;
drop function public.tg_profile_place();
drop function public.set_donor_available(boolean, boolean);
drop table public.volunteer_details;
drop function public.tg_volunteer_details_donor();
drop table public.donor_availability;
