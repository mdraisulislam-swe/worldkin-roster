// Local-only checks for supabase/proposals/wk23_private_reviews.sql (NOT applied to any live database).
// Usage: node wk23_proposal_tests.mjs <repo>/supabase
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { freshDb } from './apply.mjs';

const root = process.argv[2], prop = (f) => readFileSync(join(root, 'proposals', f), 'utf8');
const W23 = prop('wk23_private_reviews.sql'), RB23 = prop('wk23_private_reviews_rollback.sql');
const { db, failed, error } = await freshDb(join(root, 'migrations'));
if (failed) { console.log('MIGRATION FAILED', failed, error); process.exit(1); }
const results = [], uid = {};
async function run(role, sub, sql, p = []) {
  await db.exec('begin');
  try {
    if (role) { await db.exec(`set local role ${role}`); await db.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify(sub ? { sub, role } : { role })]); }
    const r = await db.query(sql, p); await db.exec('commit'); return { ok: true, rows: r.rows };
  } catch (e) { await db.exec('rollback'); return { ok: false, msg: e.message }; }
}
const as = (n, s, p) => run('authenticated', uid[n], s, p), anon = (s, p) => run('anon', null, s, p), op = (s, p) => run(null, null, s, p);
const val = (r) => (r.ok && r.rows[0] ? Object.values(r.rows[0])[0] : undefined);
const check = (id, desc, cond, d) => results.push({ id, pass: !!cond, desc, detail: cond ? '' : JSON.stringify(d ?? null).slice(0, 220) });
const must = async (r, w) => { const x = await r; if (!x.ok) { console.log('SETUP FAILED', w, x.msg); process.exit(1); } return x; };
const tx = async (d, s) => { try { await d.exec('begin;\n' + s + '\ncommit;'); return ''; } catch (e) { await d.exec('rollback'); return e.message; } };
const defs = async (d) => JSON.stringify((await d.query(`select oid::regprocedure::text n, md5(pg_get_functiondef(oid)) h, proacl::text a from pg_proc where pronamespace='public'::regnamespace order by 1`)).rows);
const rel = async (d) => JSON.stringify((await d.query(`select policyname||coalesce(qual,'') x from pg_policies union all select relname||relkind::text||coalesce(relacl::text,'') from pg_class where relnamespace='public'::regnamespace union all select tgname::text from pg_trigger where not tgisinternal order by 1`)).rows);

const V = Array.from({ length: 12 }, (_, i) => `v${i + 1}`);
for (const u of ['admin', 'o1', 'c1', 'o2', ...V]) uid[u] = val(await must(op(`insert into auth.users (email, raw_user_meta_data, email_confirmed_at) values ($1,$2,now()) returning id`, [`${u}@wk.test`, { full_name: `First${u} Last` }]), u));
await must(op(`update public.profiles set platform_role='platform_admin' where id=$1`, [uid.admin]), 'admin');
const mkOrg = async (who, slug) => { const o = val(await must(as(who, `select public.create_organization($1,$1,'health','BD','d',null)`, [slug]), slug)); await must(as('admin', `select public.review_organization($1,'verified',null)`, [o]), 'verify'); return o; };
const A = await mkOrg('o1', 'org-a'), B = await mkOrg('o2', 'org-b');
await must(op(`insert into public.org_members (org_id,user_id,role) values ($1,$2,'coordinator')`, [A, uid.c1]), 'c1');
let h = 0;
/** One verified participation and its review, by the real functions. */
async function review(who, rating, org = A, comment = `secret words of ${who}`) {
  h += 1;
  const boss = org === A ? 'o1' : 'o2';
  const o = val(await must(op(`insert into public.opportunities (country_code,city,org_id,title,description,cause,status,created_by) values ('BD','Dhaka',$1,'Role','A description long enough for the check.','health','published',$2) returning id`, [org, uid[boss]]), 'opp'));
  const s = val(await must(op(`insert into public.shifts (opportunity_id,org_id,starts_at,ends_at,capacity,created_by) values ($1,$2,now()-make_interval(mins=>$4)-interval '2 hours',now()-make_interval(mins=>$4),9,$3) returning id`, [o, org, uid[boss], 60 + h * 150]), 'shift'));
  const g = val(await must(op(`insert into public.signups (shift_id,org_id,volunteer_id,status,slot,idempotency_key) select id,org_id,$2,'confirmed',tstzrange(starts_at,ends_at),gen_random_uuid() from public.shifts where id=$1 returning id`, [s, uid[who]]), 'signup'));
  await must(as(boss, 'select public.record_attendance($1,true,1,null)', [g]), 'attend');
  const p = val(await op('select id from public.participation_records where signup_id=$1', [g]));
  return as(who, 'select public.submit_feedback($1,$2,$3)', [p, rating, comment]);
}
const rating = async (org = A, who) => val(await (who ? as(who, 'select public.org_rating($1)', [org]) : anon('select public.org_rating($1)', [org])));
const listed = async (org = A) => (await anon('select * from public.list_organizations()')).rows.find((r) => r.id === org);
const same = async (avg, n, org = A) => { const r = await rating(org), l = await listed(org); return (avg === null ? r.average === null : Number(r.average) === avg) && Number(r.reviewers) === n && (avg === null ? l.average_rating === null : Number(l.average_rating) === avg) && Number(l.review_count) === n; };

await must(review('v1', 1), 'r1');
check('G1', 'today: visitors read the comment and the first name of a single review', (await anon('select * from public.org_feedback($1)', [A])).rows[0]?.comment === 'secret words of v1' && (await anon('select * from public.org_feedback($1)', [A])).rows[0]?.reviewer_first_name === 'Firstv1');
check('G2', 'today: the organization is told the rating at once', val(await op(`select body from public.notifications where user_id=$1 and kind='feedback_new'`, [uid.o1])) === '1/5');
const all = `select md5(string_agg(f::text,'|' order by f.id)) from public.feedback f`, before = val(await op(all)), d0 = JSON.parse(await defs(db));
check('P1', 'applies', (await tx(db, W23)) === '');
const d1 = Object.fromEntries(JSON.parse(await defs(db)).map((x) => [x.n, x]));
check('P2', 'only the two reading functions change; grants stay', d0.filter((x) => d1[x.n].h !== x.h).map((x) => x.n.split('(')[0]).sort().join() === 'list_organizations,org_feedback' && d0.every((x) => d1[x.n].a === x.a));
check('P3', 'no review is changed or deleted', val(await op(all)) === before);
check('P4', 'internals are closed, the rating is public', val(await op(`select count(*)::int from pg_proc where pronamespace='public'::regnamespace and proname in ('_org_rating','tg_no_review_notification') and (has_function_privilege('anon',oid,'execute') or has_function_privilege('authenticated',oid,'execute'))`)) === 0 && val(await op(`select has_function_privilege('anon','public.org_rating(uuid)','execute')`)) === true);

// ---- privacy
for (const who of [null, 'o1', 'c1', 'o2', 'v1', 'v2']) { const r = await (who ? as(who, 'select * from public.org_feedback($1)', [A]) : anon('select * from public.org_feedback($1)', [A])); check(`V1-${who ?? 'visitor'}`, 'no comment, name or single rating', r.ok && r.rows.length === 0, r); }
check('V2', 'platform administrators still read them', (await as('admin', 'select * from public.org_feedback($1)', [A])).rows.length === 1);
for (const who of ['o1', 'c1', 'o2', 'v2']) check(`V3-${who}`, 'nor from the table', (await as(who, 'select id from public.feedback')).rows.length === 0);
check('V4', 'visitors cannot read the table', !(await anon('select id from public.feedback')).ok);
check('V5', 'the author keeps the own review', (await as('v1', 'select comment from public.feedback')).rows[0]?.comment === 'secret words of v1' && (await as('v1', 'select * from public.my_participation()')).rows[0]?.feedback_rating === 1);
check('V6', 'one review shows nothing', await same(null, 0));

// ---- minimum, one person one voice, groups of five
for (let i = 0; i < 4; i++) await must(review('v1', 5), 'same person');
check('N1', 'one person with five reviews shows nothing', await same(null, 0));
for (const [v, r] of [['v2', 2], ['v3', 3], ['v4', 4]]) await must(review(v, r), v);
check('N2', 'four people show nothing', await same(null, 0));
await must(review('v5', 5), 'v5'); check('N3', 'five people show the average of their first reviews', await same(3, 5), await rating());
for (const v of ['v6', 'v7', 'v8', 'v9']) { await must(review(v, 1), v); check(`N4-${v}`, 'one more review never changes it', await same(3, 5), await rating()); }
await must(review('v2', 5), 'again'); check('N5', 'nor a second review by someone already counted', await same(3, 5));
await must(review('v10', 1), 'v10'); check('N6', 'ten people: the next group counts', await same(2, 10), await rating());
check('N6b', 'one decimal', /"average": [0-9][.][0-9][,}]/.test(val(await anon('select public.org_rating($1)::text', [A]))), val(await anon('select public.org_rating($1)::text', [A])));
check('N7', 'another organization is separate', await same(null, 0, B)); await must(review('v1', 5, B), 'B'); check('N8', 'and starts from zero', await same(null, 0, B) && await same(2, 10));
const hid = val(await op('select id from public.feedback where org_id=$1 and volunteer_id=$2', [A, uid.v5])); await must(as('admin', `select public.moderate_feedback($1,'hidden','language')`, [hid]), 'hide');
check('N9', 'a hidden review does not count, and nine people make one group', await same(2.2, 5), await rating());
await must(as('admin', `select public.moderate_feedback($1,'published',null)`, [hid]), 'show'); check('N10', 'restored', await same(2, 10));
check('N11', 'visitors, members and administrators see the same', JSON.stringify(await rating()) === JSON.stringify(await rating(A, 'o1')) && JSON.stringify(await rating()) === JSON.stringify(await rating(A, 'admin')) && Object.keys(await rating()).sort().join() === 'average,reviewers');
await must(as('admin', `select public.review_organization($1,'suspended','reason')`, [A]), 's'); check('N12', 'a suspended organization shows nothing to visitors', (await rating()) === null && (await rating(A, 'v1')) === null); await must(as('admin', `select public.review_organization($1,'verified',null)`, [A]), 'v');
check('N13', 'unknown organization', (await rating('00000000-0000-4000-8000-000000000000')) === null);

// ---- notifications and unchanged rules
check('T1', 'no notification about the later reviews', val(await op(`select count(*)::int from public.notifications where kind='feedback_new'`)) === 1);
check('T2', 'other notifications still arrive', val(await op(`select count(*)::int from public.notifications where kind='hours_verified'`)) > 5);
check('T3', 'still only for a verified participation, once', (await as('v12', 'select public.submit_feedback($1,5,null)', [val(await op('select id from public.participation_records limit 1'))])).msg?.includes('WK_PARTICIPATION_NOT_FOUND') && (await as('v5', 'select public.submit_feedback($1,5,null)', [val(await op('select id from public.participation_records where volunteer_id=$1', [uid.v5]))])).msg?.includes('WK_ALREADY_REVIEWED'));
check('T4', 'the list keeps its columns and order', Object.keys((await anon('select * from public.list_organizations()')).rows[0]).join() === 'id,name,slug,description,cause,org_type,country_code,city,website,logo_url,published_opportunities,average_rating,review_count,total_count' && (await anon('select * from public.list_organizations()')).rows.length === 2);
check('T5', 'the audit log has no comment', val(await op(`select count(*)::int from public.audit_logs where details::text like '%secret words%'`)) === 0);

// ---- rollback and other proposals
const { db: d2 } = await freshDb(join(root, 'migrations')); const base = [await defs(d2), await rel(d2)];
check('B1', 'apply, roll back: exactly as before', (await tx(d2, W23)) === '' && (await tx(d2, RB23)) === '' && (await defs(d2)) === base[0] && (await rel(d2)) === base[1]);
const others = ['wk18_suspended_person_access', 'wk17_suspension_access', 'wk20_team_roles', 'wk21_trust', 'wk22_safety'];
let seq = await tx(d2, W23); for (const o of others) seq += await tx(d2, prop(`${o}.sql`)); seq += await tx(d2, RB23); seq += await tx(d2, W23);
check('B2', 'with wk17, wk18, wk20, wk21 and wk22, before and after', seq === '', seq);
let s2 = ''; for (const o of others) s2 += await tx(db, prop(`${o}.sql`)); check('B3', 'after wk17 a new review still sends no notification and changes nothing', s2 === '' && (await review('v11', 5)).ok && val(await op(`select count(*)::int from public.notifications where kind='feedback_new'`)) === 1 && await same(2, 10), s2);

const pass = results.filter((r) => r.pass).length;
for (const r of results) if (!r.pass) console.log(`FAIL ${r.id} ${r.desc}${r.detail ? ' :: ' + r.detail : ''}`);
console.log(`\n${pass}/${results.length} passed`);
process.exit(pass === results.length ? 0 : 1);
