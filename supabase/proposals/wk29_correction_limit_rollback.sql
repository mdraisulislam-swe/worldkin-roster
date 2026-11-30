-- Rollback of wk29 (NOT APPLIED). Removes the rules only; no data is touched. Run before the rollback of wk28 or wk17.
drop trigger if exists participation_no_reverse_of_correction on public.participation_records;
drop function if exists public.tg_no_reverse_of_correction();
drop trigger if exists attendance_corrections_note on public.attendance_corrections;
drop trigger if exists attendance_corrections_limit on public.attendance_corrections;
drop function if exists public.tg_correction_has_note();
drop function if exists public.tg_correction_limit();
