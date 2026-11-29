# Worldkin Roster — professional engineering & security audit (read-only)

| | |
|---|---|
| **Date** | 2026-11-29 (BDT) |
| **Target** | Production `https://worldkin-roster.vercel.app` (main `d950453`), Supabase `ekkvwgohpzliwbmjnrth` |
| **Method** | **Read-only.** Supabase security and performance advisors; two catalog-only SQL queries (no table data read); anonymous HTTP header check; dependency audit; targeted source reads; reuse of the existing evidence in `docs/evidence/` and `docs/HACKATHON_SCORECARD.md` |
| **Not done** | Writes, exploitation, brute force, account creation, emails, code or config changes |

## 1. Executive summary

The application is in **good, evidence-backed condition**.

- **No CRITICAL issues were found.**
- **Security is solid:**
  - RLS is on for every public table, and every one has policies.
  - All 60 SECURITY DEFINER functions pin `search_path`.
  - Every admin RPC checks `is_platform_admin`.
  - The anon role has no table write grants.
  - The private documents bucket is enforced by policy.
  - Production sends HSTS, `X-Frame-Options: DENY`, `nosniff` and a referrer policy.
  - Runtime dependencies have 0 known vulnerabilities.
- **Main risks are verification and configuration gaps, not code defects:**
  - authentication on Production is not fully verified;
  - organizer isolation and non-admin denial have no browser evidence (no demo accounts);
  - leaked-password protection is off;
  - there is no Content-Security-Policy;
  - the database lacks foreign-key indexes for scale.

## 2. Critical issues

None found.

## 3. High-priority issues

| ID | Severity | Component | Evidence | Impact | Recommendation | Needs approval |
|---|---|---|---|---|---|---|
| H-1 | HIGH | Auth on Production (M03) | `production-auth-check.md`: UI and validation PASS; real sign-in and the emailed reset are NOT VERIFIED; the Production redirect URL is unconfirmed | Reset links may land on the wrong page; judges could hit a broken reset | Owner adds `https://worldkin-roster.vercel.app/**` to Redirect URLs, pastes the code-only signup template, then tests one sign-in and one reset | Yes (Supabase settings) |
| H-2 | HIGH (judging) | A03 demonstration | `preview_current_build_2dfe9c5.md`: non-admin denial and organizer isolation BLOCKED in a browser. Database isolation is proven live (L11, L15, L18, S1–S4) | The strongest A03 story can't be shown live in the UI | Create two **demo** accounts (volunteer + organization admin, `@worldkin.test`) and record the isolation test once | Yes (accounts on the shared database) |
| H-3 | HIGH (submission) | Video S01 | Not recorded | Submission is incomplete; 4 "understanding" marks unproven | Record using `docs/DEMO_SCRIPT.md` | Owner action |

## 4. Medium-priority issues

| ID | Severity | Component | Evidence | Impact | Recommendation | Needs approval |
|---|---|---|---|---|---|---|
| M-1 | MEDIUM | Supabase Auth | Security advisor WARN: leaked-password protection disabled | Users can choose known-breached passwords (the app already enforces 8–72 characters) | Enable it in the Auth settings (may need a paid plan) | Yes |
| M-2 | MEDIUM | HTTP headers (`vercel.json`) | `curl -I` on Production: no `Content-Security-Policy` or `Permissions-Policy` | Less defence-in-depth against injected scripts (no XSS sink was found) | Add a CSP allowing self, Supabase, `tile.openstreetmap.org`, `images.unsplash.com`, `i.ytimg.com`, `youtube-nocookie.com` and Google Fonts; test on a Preview first | Yes (deployment) |
| M-3 | MEDIUM (scale) | Database indexes | Performance advisor INFO: 27 unindexed foreign keys, for example `signups_shift_org_fkey`, `offers_application_org_fkey`, `shifts_opportunity_org_fkey`, `applications_opportunity_org_fkey` | Fine at today's volume; joins and cascades get slower as data grows | One migration adding covering indexes for the join-path keys only | Yes (migration) |
| M-4 | MEDIUM (product) | Emergency module | Draft `supabase/proposals/wk12_location_emergency.sql` (32/32 local checks) is not applied | `/emergency` is honest but cannot send requests | Apply after review, then set `EMERGENCY_BACKEND_LIVE = true` | Yes (migration) |

## 5. Low-priority improvements

| ID | Severity | Component | Evidence | Recommendation | Needs approval |
|---|---|---|---|---|---|
| L-1 | LOW | `shares_org_with(uuid)` RPC | Executable by signed-in users (advisor); body only checks the caller's own memberships | Reveals only whether the caller shares an organization with a known user UUID; revoke EXECUTE from `authenticated` if no client calls it (policies still work) | Yes (migration) |
| L-2 | LOW | Front-end bundle | Last build: main `index` 340.8 kB (105.3 kB gzip); map chunk lazy 61 kB gzip | Split the admin and organization workspaces further if first-load speed matters | No (code; needs a release) |
| L-3 | LOW | Map tiles | OpenStreetMap public tiles (usage policy) | Use a keyed tile provider before real traffic | Yes (key) |
| L-4 | LOW | UI | Known B4 (footer "Report a concern" needs sign-in) and B5 (tab label truncated at 375 px) | Small copy and layout fixes | No |
| L-5 | INFO | Unused indexes | Advisor: 4 never used (`opportunities_search_idx`, …) | Keep until real traffic, then review | — |

## 6. Security findings (A03)

| Check | Result | Evidence |
|---|---|---|
| RLS on all public tables | PASS | Catalog: 0 tables with RLS off, 0 RLS tables without policies |
| SECURITY DEFINER hardening | PASS | 60/60 pin `search_path` |
| Admin-only RPCs guarded server-side | PASS | Every `admin_*`, `review_organization`, `moderate_feedback` and `respond_complaint` calls `is_platform_admin` |
| Anon access | PASS | No anon INSERT/UPDATE/DELETE grants. The 9 anon-callable functions are public reads (search, listings, stats, availability, feedback) or helpers that only describe the caller (`auth.uid()` is null for anon) |
| Advisor "SECURITY DEFINER callable" WARNs (52) | INFO (by design) | Each RPC checks the caller inside; proven live by L1–L18 and S1–S4 (`live_wk06/security.txt`) |
| Storage | PASS | `org-docs` private (read only through an organization-membership check); `avatars` public-read by URL, write and list limited to the owner's folder |
| Client-side vs server-side authorization | PASS | UI guards are convenience; enforcement is RLS + RPC checks (see above) |
| XSS sinks | PASS | One `dangerouslySetInnerHTML`, in `Icon.tsx`, rendering static constants only; map popups use `textContent` |
| Session data in the browser | PASS | `sessionStorage` holds the pending sign-up email only, never a password; Supabase session via supabase-js |
| Transport and frame headers | PASS | HSTS (2 years, preload), `X-Frame-Options: DENY`, `nosniff`, `strict-origin-when-cross-origin` |
| Leaked-password protection | **FAIL (config)** | Advisor WARN → M-1 |
| CSP | **Missing** | → M-2 |
| Browser proof of isolation | **BLOCKED** | → H-2 |

## 7. Database & concurrency findings (A05)

| Check | Result | Evidence |
|---|---|---|
| Last-seat race | PASS | Live C1–C2 ×3: 1 confirmed + 1 waitlisted, never overbooked (`live_wk06/apps_run*.txt`, `a05_run*.txt`) |
| Atomic booking | PASS | `_join_shift_core` row lock + capacity check inside the transaction (reviewed earlier, unchanged) |
| Idempotency / duplicates | PASS | Idempotency-key unique index; triple accept → 1 sign-up; 5 parallel applications → 1 |
| Referential integrity | PASS | Foreign keys on all relations; partial-unique and exclusion constraints |
| Query efficiency | RISK (scale) | 27 unindexed foreign keys → M-3 |
| New gap needing re-test | None | No database change since the recorded runs, so the stress tests were not repeated |

## 8. Functional testing results (reused evidence; Production not modified)

| Journey | Status | Evidence |
|---|---|---|
| Public pages, map, emergency UI, media, event capacity, organization profile | PASS (Preview `2dfe9c5`) | `FINAL_IMPLEMENTATION_REPORT.md` §L |
| Volunteer workspace (7 pages) | PASS (Preview `2dfe9c5`) | `preview_current_build_2dfe9c5.md` |
| Admin workspace (7 sections) | PASS (Preview `2dfe9c5`) | same file |
| Logout + signed-out guards | PASS | same file |
| Applications → offers → shifts → attendance | PASS via live API ×3; NOT VERIFIED as a browser journey | `live_wk06/apps_run*.txt` |
| Organization workspace in a browser | BLOCKED (no demo organization admin) | — |
| Production sign-in / reset end to end | NOT VERIFIED | `production-auth-check.md` |
| Same pages on Production `d950453` | PARTIAL: public and auth UI only | `production-auth-check.md`; HTTP 200 + new bundle |

## 9. Performance & accessibility

| Area | Result | Evidence |
|---|---|---|
| Responsive layout | PASS | 85 sweep checks at 375–1440 px, 0 overflow |
| Console and network errors | PASS on checked pages | Earlier browser runs; Production auth pages (0 console errors) |
| Bundle | OK, could improve (L-2) | Build output |
| Database performance | OK now, risk at scale (M-3) | Advisor |
| Accessibility audit (axe / Lighthouse) | NOT VERIFIED | Not run; manual checks only (one `h1`, labels, keyboard tabs) |

## 10. Hackathon judge perspective

| | |
|---|---|
| **Strengths** | A real problem (verified volunteering, overbooking, unverifiable hours); a working three-role platform; live, repeatable A03 and A05 evidence that matches the official test wording; honest placeholders; a public repository and Production |
| **Weaknesses a judge may hit** | (1) No video yet. (2) A live sign-in or reset on Production that hasn't been verified. (3) The organizer-isolation demo needs accounts that don't exist yet. (4) The emergency, media and video sections read as "not yet active". (5) No accessibility score to show |
| **Evidence-backed score** | **88 / 100** (`HACKATHON_SCORECARD.md`); 12 at risk, mostly addressed by H-1 to H-3 |

## 11. Recommended fix roadmap

| Order | ID | Priority | Risk of the change | User impact | Effort | Approval |
|---|---|---|---|---|---|---|
| 1 | H-1 | High | Low (settings only) | High | 15 min | Yes |
| 2 | H-3 | High | None | High (submission) | 1–2 h | Owner |
| 3 | H-2 | High | Low (2 demo accounts) | High (A03 demo) | 30 min | Yes |
| 4 | M-1 | Medium | Low | Medium | 5 min | Yes |
| 5 | M-2 | Medium | Medium (a wrong CSP breaks the map or fonts → test on a Preview) | Medium | 1 h | Yes |
| 6 | M-3 | Medium | Low (additive indexes) | Low now | 30 min | Yes (migration) |
| 7 | M-4 | Medium | Medium (new tables) | Medium | 1–2 h | Yes (migration) |
| 8 | L-1 to L-4 | Low | Low | Low | ≤ 1 h each | Mixed |

## 12. Final verdict

- **Verified issues:**
  - leaked-password protection disabled (M-1);
  - missing CSP (M-2);
  - 27 unindexed foreign keys (M-3);
  - known cosmetic items B4 and B5 (L-4).
- **Potential risks (not defects):**
  - Production reset flow depends on a redirect URL that hasn't been confirmed (H-1);
  - performance at scale (M-3);
  - OpenStreetMap tile policy (L-3);
  - `shares_org_with` membership probe (L-1).
- **Unverified areas:**
  - organizer isolation and non-admin denial in a browser;
  - Production sign-in and reset end to end;
  - the full workflow as a browser journey;
  - an automated accessibility audit;
  - `avatars` allowed MIME types.
- **No CRITICAL vulnerability or data-integrity defect was found.**
- **No code, configuration, database or Production change was made by this audit.**
