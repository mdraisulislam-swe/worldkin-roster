-- ROLLBACK for wk27. NOT APPLIED. DELETES announcements and preferences; notifications already sent stay.
drop function public.org_report(uuid, date, date);
drop trigger notifications_muted on public.notifications;
drop function public.tg_muted_notification();
drop table public.notification_preferences;
drop function public.send_announcement(uuid, text, text);
drop table public.announcements;
