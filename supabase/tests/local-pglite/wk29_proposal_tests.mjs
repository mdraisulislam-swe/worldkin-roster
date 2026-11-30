// Local-only checks for supabase/proposals/wk29_correction_limit.sql (NOT applied to any live database).
// Usage: node wk29_proposal_tests.mjs <repo>/supabase
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { freshDb } from './apply.mjs';

const root = process.argv[2], prop = (f) => readFileSync(join(root, 'proposals', f), 'utf8');
const { db, failed, error } = await freshDb(join(root, 'migrations'));
if (failed) { console.log('MIGRATION FAILED', failed, error); process.exit(1); }
const results = [], uid = {};
async function run(role, sub, sql, p = []) {
  await db.exec('begin');
  try {
    if (role) { await db.exec(`set local role ${role}`); await db.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub, role })]); }
    const r = await db.query(sql, p); await db.exec('commit'); return { ok: true, rows: r.rows };
  } catch (e) { await db.exec('rollback'); return { ok: false, msg: e.message }; }
}
const as = (n, s, p) => run('authenticated', uid[n], s, p), op = (s, p) => run(null, null, s, p);
const val = (r) => (r.ok && r.rows[0] ? Object.values(r.rows[0])[0] : undefined);
const check = (id, desc, cond, d) => results.push({ id, pass: !!cond, desc, detail: cond ? '' : JSON.stringify(d ?? null).slice(0, 220) });
const refused = (id, d, r, c) => check(id, d, !r.ok && r.msg.includes(c), r), allowed = (id, d, r) => check(id, d, r.ok, r);
const must = async (r, w) => { const x = await r; if (!x.ok) { console.log('SETUP FAILED', w, x.msg); process.exit(1); } return x; };
const tx = async (s) => { try { await db.exec('begin;\n' + s + '\ncommit;'); return ''; } catch (e) { await db.exec('rollback'); return e.message; } };
const snap = async () => JSON.stringify((await db.query(`select oid::regprocedure::text x, md5(pg_get_functiondef(oid))||coalesce(proacl::text,'') y from pg_proc where pronamespace='public'::regnamespace and prokind='f' union all select tgrelid::regclass::text||tgname, pg_get_triggerdef(oid) from pg_trigger where not tgisinternal order by 1,2`)).rows);
const raw = (s) => db.exec(`set session_replication_role = replica; ${s}; set session_replication_role = default;`);

for (const u of ['admin', 'a1', 'v1', 'v2', 'v3']) uid[u] = val(await must(op(`insert into auth.users (email, raw_user_meta_data, email_confirmed_at) values ($1,$2,now()) returning id`, [`${u}@wk.test`, { full_name: u }]), u));
await must(op(`update public.profiles set platform_role='platform_admin' where id=$1`, [uid.admin]), 'admin');
const A = val(await must(as('a1', `select public.create_organization('org-a','org-a','health','BD','d',null)`), 'org')); await must(as('admin', `select public.review_organization($1,'verified',null)`, [A]), 'verify');
let n = 0;
const shift = async () => { const k = ++n, o = val(await must(op(`insert into public.opportunities (country_code,city,org_id,title,description,cause,status,created_by) values ('BD','Dhaka',$1,$2,'A description long enough for the check.','health','published',$3) returning id`, [A, `Listing ${k}`, uid.a1]), 'opp')); return val(await must(op(`insert into public.shifts (opportunity_id,org_id,starts_at,ends_at,capacity,waitlist_limit,created_by) values ($1,$2,now()+make_interval(hours=>$3),now()+make_interval(hours=>$3+2),5,5,$4) returning id`, [o, A, 24 + k * 4, uid.a1]), 'shift')); };
const signup = async (u, s) => { await must(as(u, 'select public.join_shift($1,gen_random_uuid())', [s]), 'join'); return val(await op('select id from public.signups where shift_id=$1 and volunteer_id=$2', [s, uid[u]])); };
const past = (s, days = 0) => raw(`update public.shifts set starts_at=now()-interval '${days * 24 + 3} hours', ends_at=now()-interval '${days * 24 + 1} hours' where id='${s}'`);
const marks = async (s, start, end) => { for (const [k, m] of [['started', start], ['completed', end]]) if (m !== null) await raw(`insert into public.work_marks (signup_id,org_id,volunteer_id,kind,marked_at,marked_by) select id,org_id,volunteer_id,'${k}',now()-interval '${m} minutes','${uid.a1}' from public.signups where shift_id='${s}'`); };
const attend = (g, h) => as('a1', 'select public.record_attendance($1,true,$2,null)', [g, h]);
const rec = async (g) => val(await op('select id from public.participation_records where signup_id=$1', [g]));
const WHY = 'A reason that is long enough.', EV = 'Evidence that is long enough.';
const correct = async (g, from, to, why = WHY, ev = EV) => as('admin', 'select public.admin_correct_attendance($1,$2,$3,$4,$5)', [await rec(g), from, to, why, ev]);
const resolve = (g, att, h) => as('admin', 'select public.admin_resolve_attendance($1,$2,$3,$4,$5)', [g, att, h, WHY, EV]);
const now_ = async (g) => Number(val(await op('select r.hours + coalesce((select sum(hours_delta) from public.attendance_corrections c where c.participation_id=r.id),0) from public.participation_records r where r.signup_id=$1', [g])));

// A record and a correction from before the rules.
const oldS = await shift(), oldG = await signup('v1', oldS); await past(oldS); await must(attend(oldG, 1.5), 'old');
check('P0', 'it does not install without wk17 and wk28', (await tx(prop('wk29_correction_limit.sql'))).includes('needs wk17 and wk28'));
for (const f of ['wk18_suspended_person_access', 'wk17_suspension_access', 'wk28_staff_hours']) { const e = await tx(prop(`${f}.sql`)); if (e) { console.log('SETUP FAILED', f, e); process.exit(1); } }
await must(correct(oldG, 1.5, 1.25), 'old correction');
const keep = async () => JSON.stringify([(await db.query('select * from public.participation_records order by id')).rows, (await db.query('select * from public.attendance_corrections order by id')).rows]), k0 = await keep(), base = await snap();
check('P1', 'applies, rolls back exactly, applies again', (await tx(prop('wk29_correction_limit.sql'))) === '' && (await tx(prop('wk29_correction_limit_rollback.sql'))) === '' && (await snap()) === base && (await tx(prop('wk29_correction_limit.sql'))) === '');
check('P2', 'earlier records and corrections are unchanged', (await keep()) === k0);
check('P3', 'app roles cannot call the new functions; search_path is fixed', val(await op(`select count(*)=3 and bool_and(not has_function_privilege('authenticated',oid,'execute') and not has_function_privilege('anon',oid,'execute') and proconfig::text like '%search_path=%') from pg_proc where proname in ('tg_correction_limit','tg_correction_has_note','tg_no_reverse_of_correction')`)) === true);

// ---- with marks: 1 hour worked of a planned 2
const s1 = await shift(), g1 = await signup('v1', s1); await past(s1); await marks(s1, 120, 60); await must(attend(g1, 0.5), 'a1');
refused('M1', 'above the recorded time, although inside the planned shift', await correct(g1, 0.5, 1.5), 'WK_HOURS_EXCEED_RECORDED'); refused('M2', 'by one hundredth', await correct(g1, 0.5, 1.01), 'WK_HOURS_EXCEED_RECORDED');
check('M3', 'a refusal leaves no correction, no note and no change', (await now_(g1)) === 0.5 && val(await op('select count(*)::int from public.attendance_corrections where signup_id=$1', [g1])) === 0);
allowed('M4', 'up to the recorded time', await correct(g1, 0.5, 1)); allowed('M5', 'down to zero', await correct(g1, 1, 0)); refused('M6', 'several steps do not go above it', await correct(g1, 0, 1.2), 'WK_HOURS_EXCEED_RECORDED'); allowed('M7', 'and back to it', await correct(g1, 0, 1));
const s2 = await shift(), g2 = await signup('v2', s2); await past(s2); await marks(s2, 170, 5); await must(attend(g2, 1), 'a2'); refused('M8', 'recorded longer than planned: still not above the planned shift', await correct(g2, 1, 2.5), 'WK_INVALID_HOURS'); allowed('M9', 'up to the planned shift', await correct(g2, 1, 2));
// ---- without marks
refused('W1', 'an older record: not above what was first verified', await correct(oldG, 1.25, 1.75), 'WK_WORK_TIME_MISSING'); allowed('W2', 'what was first verified can be put back', await correct(oldG, 1.25, 1.5)); refused('W3', 'nothing more', await correct(oldG, 1.5, 2), 'WK_WORK_TIME_MISSING'); allowed('W4', 'lowering is possible', await correct(oldG, 1.5, 1));
await raw(`insert into public.work_marks (signup_id,org_id,volunteer_id,kind,marked_at,marked_by) select id,org_id,volunteer_id,'started',now()-interval '3 hours','${uid.a1}' from public.signups where id='${oldG}'`); refused('W5', 'one mark is not enough', await correct(oldG, 1, 1.75), 'WK_WORK_TIME_MISSING');
// ---- the other administrator path: hours nobody recorded, and a wrong no-show
const s3 = await shift(), g3 = await signup('v2', s3); await past(s3, 8); refused('N1', 'no marks: an administrator cannot give hours', await resolve(g3, true, 0.5), 'WK_WORK_TIME_MISSING'); check('N2', 'nothing is half saved', val(await op('select status::text from public.signups where id=$1', [g3])) === 'confirmed'); allowed('N3', 'absence is possible', await resolve(g3, false, null));
refused('N4', 'a no-show without marks stays without hours', await resolve(g3, true, 0.5), 'WK_WORK_TIME_MISSING');
const s4 = await shift(), g4 = await signup('v3', s4); await past(s4, 8); await marks(s4, 8 * 1440 + 120, 8 * 1440 + 60); refused('N5', 'with marks: not above them', await resolve(g4, true, 1.5), 'WK_HOURS_EXCEED_RECORDED'); allowed('N6', 'up to them', await resolve(g4, true, 1)); refused('N7', 'and a later correction cannot go above either', await correct(g4, 1, 1.4), 'WK_HOURS_EXCEED_RECORDED');
const s5 = await shift(), g5 = await signup('v3', s5); await past(s5); await marks(s5, 120, 60); await must(as('a1', 'select public.record_attendance($1,false,null,null)', [g5]), 'ns'); refused('N8', 'a wrong no-show: not above the marks', await resolve(g5, true, 1.5), 'WK_HOURS_EXCEED_RECORDED'); allowed('N9', 'up to the marks, with its correction entry', await resolve(g5, true, 1)); check('N10', 'the entry is there', val(await op(`select count(*)::int from public.attendance_corrections where signup_id=$1 and kind='no_show_reversed'`, [g5])) === 1);
// ---- reason, evidence, who
for (const [id, w, e, c] of [['E1', '', EV, 'WK_REASON_REQUIRED'], ['E2', null, EV, 'WK_REASON_REQUIRED'], ['E3', WHY, '', 'WK_EVIDENCE_REQUIRED'], ['E4', WHY, 'short', 'WK_EVIDENCE_REQUIRED']]) refused(id, 'reason and evidence are needed', await correct(g1, 1, 0.5, w, e), c);
const ins = `insert into public.attendance_corrections (participation_id,seq,signup_id,org_id,volunteer_id,kind,hours_before,hours_delta,hours_after,corrected_by) select id,99,signup_id,org_id,volunteer_id,'hours',1,-0.5,0.5,'${uid.admin}' from public.participation_records where signup_id='${g1}'`;
refused('E5', 'a correction without its note cannot be saved, whatever wrote it', await op(ins), 'WK_EVIDENCE_REQUIRED');
for (const u of ['a1', 'v1']) refused(`E6-${u}`, 'only administrators', await as(u, 'select public.admin_correct_attendance($1,1,0.5,$2,$3)', [await rec(g1), WHY, EV]), 'WK_FORBIDDEN');
check('E7', 'the history is complete: entries, notes and audit match, and cannot be changed', val(await op(`select (select count(*) from public.attendance_corrections)=(select count(*) from public.attendance_correction_notes) and (select count(*) from public.attendance_corrections where kind='hours')=(select count(*) from public.audit_logs where action='correct_attendance')`)) === true && (await op('update public.attendance_corrections set hours_after=1')).msg.includes('WK_APPEND_ONLY'));
// ---- mutual
await raw(`insert into public.participation_records (signup_id,shift_id,org_id,volunteer_id,hours,verified_by) select gen_random_uuid(),shift_id,org_id,'${uid.admin}',1,'${uid.v2}' from public.signups where id='${g2}'`);
refused('R1', 'an administrator cannot raise the hours of a person who confirmed theirs', await (async () => { await must(correct(g2, 2, 1), 'down'); return correct(g2, 1, 1.5); })(), 'WK_RECIPROCAL_VERIFICATION'); allowed('R2', 'lowering is possible', await correct(g2, 1, 0.5));
// ---- mutual, through corrections. "admin" also volunteers; "adm2" is a second administrator who also volunteers.
uid.adm2 = val(await must(op(`insert into auth.users (email, raw_user_meta_data, email_confirmed_at) values ('adm2@wk.test','{"full_name":"adm2"}',now()) returning id`), 'adm2')); await must(op(`update public.profiles set platform_role='platform_admin' where id=$1`, [uid.adm2]), 'adm2');
const work = async (u, h) => { const s = await shift(), g = await signup(u, s); await past(s); await marks(s, 180, 60); if (h) await must(attend(g, h), 'work'); return g; };
const fix = async (who, g, from, to) => as(who, 'select public.admin_correct_attendance($1,$2,$3,$4,$5)', [await rec(g), from, to, WHY, EV]);
const x2 = await work('adm2', 1), xa = await work('admin', 1), open2 = await work('adm2'), openA = await work('admin');
allowed('R3', 'admin raises the hours of adm2', await fix('admin', x2, 1, 1.5)); refused('R4', 'so adm2 cannot raise the hours of admin', await fix('adm2', xa, 1, 1.5), 'WK_RECIPROCAL_VERIFICATION'); allowed('R5', 'adm2 can lower them', await fix('adm2', xa, 1, 0.5)); refused('R6', 'and now admin cannot raise those of adm2 again', await fix('admin', x2, 1.5, 2), 'WK_RECIPROCAL_VERIFICATION');
const insRec = (g, by) => op(`insert into public.participation_records (signup_id,shift_id,org_id,volunteer_id,hours,verified_by) select id,shift_id,org_id,volunteer_id,1,$2 from public.signups where id=$1`, [g, uid[by]]);
refused('R7', 'corrected then confirm: adm2 cannot confirm admin', await insRec(openA, 'adm2'), 'WK_RECIPROCAL_VERIFICATION'); refused('R8', 'nor admin adm2', await insRec(open2, 'admin'), 'WK_RECIPROCAL_VERIFICATION'); allowed('R9', 'another person can', await attend(openA, 1));
refused('R10', 'a confirmation blocks the reverse raise (v2 confirmed admin)', await fix('admin', g2, 0.5, 1), 'WK_RECIPROCAL_VERIFICATION');
{ const s = await shift(), g = await signup('admin', s); await past(s); await marks(s, 180, 60); await must(op(`insert into public.org_members (org_id,user_id,role,created_at) values ($1,$2,'coordinator',now()-interval '30 days')`, [A, uid.v3]), 'm'); const z = (await op(`select 1 from public.participation_records where verified_by='${uid.admin}' and volunteer_id='${uid.v3}'`)).rows.length; refused('R11', 'the administrator settled the hours of v3, so v3 cannot confirm the administrator', await as('v3', 'select public.record_attendance($1,true,1,null)', [g]), 'WK_RECIPROCAL_VERIFICATION'); check('R11-setup', 'the administrator really confirmed v3', z > 0); }
{ const g = await work('v1', 1); allowed('R12', 'the same direction stays free: a person corrected before can be corrected again', await fix('admin', g, 1, 1.25)); const s = await shift(), ga = await signup('admin', s); await past(s); await marks(s, 180, 60); await must(op(`insert into public.org_members (org_id,user_id,role,created_at) values ($1,$2,'coordinator',now()-interval '30 days')`, [A, uid.v1]), 'm'); refused('R13', 'admin corrected v1, so v1 cannot confirm admin', await as('v1', 'select public.record_attendance($1,true,1,null)', [ga]), 'WK_RECIPROCAL_VERIFICATION'); check('R14', 'and nothing is half saved', val(await op('select status::text from public.signups where id=$1', [ga])) === 'confirmed'); allowed('R15', 'an uninvolved colleague can', await attend(ga, 1)); }
check('R16', 'records and corrections from before the rules are still there', JSON.parse(k0).flat().length > 0 && JSON.parse(await keep()).flat().filter((x) => JSON.parse(k0).flat().some((y) => JSON.stringify(x) === JSON.stringify(y))).length === JSON.parse(k0).flat().length);
// ---- rollback
check('T1', 'rollback with corrections present keeps them', await (async () => { const k = await keep(); return (await tx(prop('wk29_correction_limit_rollback.sql'))) === '' && (await keep()) === k; })()); allowed('T2', 'after rollback the old wk17 behaviour is back', await correct(g1, 1, 1.5));

const pass = results.filter((r) => r.pass).length;
for (const r of results) if (!r.pass) console.log(`FAIL ${r.id} ${r.desc}${r.detail ? ' :: ' + r.detail : ''}`);
console.log(`\n${pass}/${results.length} passed`);
process.exit(pass === results.length ? 0 : 1);
