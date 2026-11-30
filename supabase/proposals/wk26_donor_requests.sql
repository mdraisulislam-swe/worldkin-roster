-- ====================================================================================================
-- PROPOSAL wk26: donor count by district and anonymous donation requests
-- STATUS: NOT APPLIED. Needs the owner's explicit approval before it is copied into supabase/migrations.
-- Needs wk25. Rollback: supabase/proposals/wk26_donor_requests_rollback.sql
-- Tested locally only (PGlite): supabase/tests/local-pglite/wk26_proposal_tests.mjs
--
-- Owner policy 2026-11-30: adults 18+, only a count per district, no names or map pins, nothing below 5 donors.
--  1. donor_count(): signed-in people; rounded DOWN to a multiple of 5, zero below 5, never counting the person who asks.
--  2. A request goes to at most 50 random donors of that blood group and district. The requester never learns who or how many.
--     A donor sees the first name, the note and the date, and may accept or decline.
--  3. Only a donor who accepts shares a contact, typed for this request. It is deleted when the donor withdraws or stops being
--     available, when the request is closed, and after its date (at the next use of these functions).
--  4. Limits: one open request, three in 30 days, at most 14 days ahead. Administrators can read and close requests, but never
--     see donors or contacts. Reports go through private complaints.
-- The same blood group is matched, nothing else. No medical claim, not an emergency service.
-- RETENTION of closed requests is NOT DECIDED: do not apply before the owner decides it.
-- ====================================================================================================

do $$
begin
  if to_regclass('public.donor_availability') is null then
    raise exception 'WK26_REQUIRES_WK25';
  end if;
end;
$$;

create table public.donor_requests (
  id           uuid primary key default gen_random_uuid(),
  requester_id uuid not null references public.profiles (id) on delete cascade,
  blood_group  text not null check (blood_group in ('A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-')),
  district     text not null check (district ~ '^BD-[0-9]{2}$'),
  note         text not null check (char_length(btrim(note)) between 10 and 300),
  needed_by    date not null,
  closed_at    timestamptz,
  created_at   timestamptz not null default now()
);
create unique index donor_requests_open_idx on public.donor_requests (requester_id) where closed_at is null;
alter table public.donor_requests enable row level security;
revoke all on table public.donor_requests from public, anon, authenticated;
grant select on public.donor_requests to authenticated;
create policy donor_requests_select on public.donor_requests for select to authenticated using (requester_id = (select auth.uid()) or public.is_platform_admin());

-- No client can read this table. Everything goes through the functions below.
create table public.donor_matches (
  request_id uuid not null references public.donor_requests (id) on delete cascade,
  donor_id   uuid not null references public.profiles (id) on delete cascade,
  status     text not null default 'pending' check (status in ('pending', 'accepted', 'declined', 'withdrawn')),
  contact    text check (char_length(btrim(contact)) between 5 and 120),
  primary key (request_id, donor_id),
  constraint donor_matches_contact check ((status = 'accepted') or contact is null)
);
create index donor_matches_donor_idx on public.donor_matches (donor_id);
alter table public.donor_matches enable row level security;
revoke all on table public.donor_matches from public, anon, authenticated;

create function public._donor_today() returns date language sql stable set search_path = '' as $$ select (now() at time zone 'Asia/Dhaka')::date $$;

-- Closes requests whose date has passed; the trigger below deletes their contacts.
create function public._donor_expire()
returns void
language sql
security definer
set search_path = ''
as $$
  update public.donor_requests r set closed_at = now() where r.closed_at is null and r.needed_by < public._donor_today();
$$;
create function public.tg_donor_request_closed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.donor_matches m set contact = null, status = case when m.status = 'accepted' then 'withdrawn' else m.status end where m.request_id = new.id;
  return null;
end;
$$;
create trigger donor_requests_closed after update of closed_at on public.donor_requests
  for each row when (old.closed_at is null and new.closed_at is not null) execute function public.tg_donor_request_closed();

create function public.tg_donor_off()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.donor_matches m set status = 'withdrawn', contact = null where m.donor_id = old.user_id and m.status in ('pending', 'accepted');
  return null;
end;
$$;
create trigger donor_availability_off after update of available on public.donor_availability
  for each row when (old.available and not new.available) execute function public.tg_donor_off();
create trigger donor_availability_deleted after delete on public.donor_availability for each row execute function public.tg_donor_off();

create function public._donors(p_blood text, p_district text, p_except uuid)
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select a.user_id
  from public.donor_availability a
  join public.volunteer_details d on d.user_id = a.user_id
  join public.profiles p on p.id = a.user_id
  where a.available and p.suspended_at is null and p.country_code = 'BD' and d.blood_group = p_blood and d.district = p_district and a.user_id <> p_except;
$$;

create function public.donor_count(p_blood text, p_district text)
returns integer
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'WK_AUTH_REQUIRED' using errcode = '28000';
  end if;
  perform public._assert_active(auth.uid());
  return (select (count(*) / 5 * 5)::integer from public._donors(p_blood, p_district, auth.uid()));
end;
$$;

create function public.create_donor_request(p_blood text, p_district text, p_note text, p_needed_by date)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_id  uuid;
begin
  if v_uid is null then
    raise exception 'WK_AUTH_REQUIRED' using errcode = '28000';
  end if;
  perform public._assert_active(v_uid);
  perform public._donor_expire();
  if p_needed_by is null or p_needed_by not between public._donor_today() and public._donor_today() + 14
     or coalesce(char_length(btrim(p_note)), 0) not between 10 and 300 then
    raise exception 'WK_INVALID_INPUT' using errcode = '22023';
  end if;
  perform 1 from public.profiles p where p.id = v_uid for update;
  if exists (select 1 from public.donor_requests r where r.requester_id = v_uid and r.closed_at is null)
     or (select count(*) from public.donor_requests r where r.requester_id = v_uid and r.created_at > now() - interval '30 days') >= 3 then
    raise exception 'WK_DONOR_LIMIT' using errcode = 'P0001';
  end if;
  if (select count(*) from public._donors(p_blood, p_district, v_uid)) < 5 then
    raise exception 'WK_DONOR_TOO_FEW' using errcode = 'P0001';
  end if;
  insert into public.donor_requests (requester_id, blood_group, district, note, needed_by)
  values (v_uid, p_blood, p_district, btrim(p_note), p_needed_by) returning id into v_id;
  insert into public.donor_matches (request_id, donor_id)
  select v_id, d from public._donors(p_blood, p_district, v_uid) d order by random() limit 50;
  perform public._notify(m.donor_id, 'donor_request', 'You have a new request', null, '/me/donor') from public.donor_matches m where m.request_id = v_id;
  return v_id;
end;
$$;

create function public.respond_donor_request(p_request_id uuid, p_accept boolean, p_contact text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid       uuid := auth.uid();
  v_requester uuid;
begin
  if v_uid is null then
    raise exception 'WK_AUTH_REQUIRED' using errcode = '28000';
  end if;
  if p_accept is null or p_accept and coalesce(char_length(btrim(p_contact)), 0) not between 5 and 120 then
    raise exception 'WK_INVALID_INPUT' using errcode = '22023';
  end if;
  perform public._donor_expire();
  select r.requester_id into v_requester
  from public.donor_requests r join public.profiles p on p.id = r.requester_id
  where r.id = p_request_id and r.closed_at is null and p.suspended_at is null for share of r;
  if v_requester is null then
    raise exception 'WK_DONOR_REQUEST_NOT_FOUND' using errcode = 'P0002';
  end if;
  if p_accept and not exists (select 1 from public.donor_availability a where a.user_id = v_uid and a.available for share) then
    raise exception 'WK_DONOR_REQUEST_NOT_FOUND' using errcode = 'P0002';
  end if;
  update public.donor_matches m set status = case when p_accept then 'accepted' else 'declined' end, contact = case when p_accept then btrim(p_contact) end
  where m.request_id = p_request_id and m.donor_id = v_uid and (m.status = 'pending' or m.status = 'accepted' and not p_accept);
  if not found then
    raise exception 'WK_DONOR_REQUEST_NOT_FOUND' using errcode = 'P0002';
  end if;
  if p_accept then
    perform public._notify(v_requester, 'donor_request', 'Someone accepted your request', null, '/me/donor');
  end if;
end;
$$;

create function public.close_donor_request(p_request_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'WK_AUTH_REQUIRED' using errcode = '28000';
  end if;
  update public.donor_requests r set closed_at = now() where r.id = p_request_id and r.closed_at is null and (r.requester_id = auth.uid() or public.is_platform_admin());
  if not found then
    raise exception 'WK_DONOR_REQUEST_NOT_FOUND' using errcode = 'P0002';
  end if;
  if public.is_platform_admin() then
    insert into public.audit_logs (actor_id, org_id, action, entity_type, entity_id, details) values (auth.uid(), null, 'close', 'donor_requests', p_request_id, '{}'::jsonb);
  end if;
end;
$$;

-- What a donor sees.
create function public.my_donor_inbox()
returns table (request_id uuid, first_name text, blood_group text, district text, note text, needed_by date, status text)
language sql
stable
security definer
set search_path = ''
as $$
  select r.id, split_part(btrim(p.full_name), ' ', 1), r.blood_group, r.district, r.note, r.needed_by, m.status
  from public.donor_matches m
  join public.donor_requests r on r.id = m.request_id
  join public.profiles p on p.id = r.requester_id
  where m.donor_id = auth.uid() and m.status in ('pending', 'accepted') and r.closed_at is null and r.needed_by >= public._donor_today() and p.suspended_at is null
  order by r.needed_by, r.id;
$$;

-- What a requester sees: contacts of donors who accepted, nothing about the others, not even a number.
create function public.my_donor_contacts(p_request_id uuid)
returns table (first_name text, contact text)
language sql
stable
security definer
set search_path = ''
as $$
  select split_part(btrim(p.full_name), ' ', 1), m.contact
  from public.donor_requests r
  join public.donor_matches m on m.request_id = r.id
  join public.profiles p on p.id = m.donor_id
  join public.profiles me on me.id = r.requester_id
  where r.id = p_request_id and r.requester_id = auth.uid() and r.closed_at is null and r.needed_by >= public._donor_today() and m.status = 'accepted'
    and p.suspended_at is null and me.suspended_at is null
  order by 1, 2;
$$;

revoke execute on function public._donor_today(), public._donor_expire(), public.tg_donor_request_closed(), public.tg_donor_off(), public._donors(text, text, uuid) from public, anon, authenticated;
revoke execute on function public.donor_count(text, text), public.create_donor_request(text, text, text, date), public.respond_donor_request(uuid, boolean, text),
  public.close_donor_request(uuid), public.my_donor_inbox(), public.my_donor_contacts(uuid) from public, anon, authenticated;
grant execute on function public.donor_count(text, text), public.create_donor_request(text, text, text, date), public.respond_donor_request(uuid, boolean, text),
  public.close_donor_request(uuid), public.my_donor_inbox(), public.my_donor_contacts(uuid) to authenticated;
