-- ROLLBACK for wk24. NOT APPLIED. Every shared link stops working. No volunteer record changes.
drop function public.public_org_checks(uuid);
drop function public.shared_record(text);
drop function public.revoke_record_share(uuid);
drop function public.create_record_share(uuid, integer);
drop table public.record_shares;
