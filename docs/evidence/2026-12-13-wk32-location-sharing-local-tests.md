# wk32 location sharing — local test evidence (2026-12-13)

**TASK:** Verify proposal `supabase/proposals/wk32_location_sharing.sql` in the free local PGlite environment.
**STATUS:** PASS locally · NOT VERIFIED on real Supabase.
**PRODUCTION:** NO. No Supabase project, branch, setting or data was touched. No paid resources were created.

## Environment
- PGlite 0.6.0 (PostgreSQL 17, in-memory), run from a scratch folder outside the repo.
- `supabase_stub.sql` emulates the Supabase roles, `auth.uid()`, JWT claims and default grants.
- Every repo migration is applied first, then the wk32 proposal, then the rollback.
- Fixtures are inserted with `session_replication_role = replica` (test setup only): a shift starting in 30 minutes, a shift next week, signups and an application.

## Results
| Suite | Result | Raw output |
|---|---|---|
| `wk32_proposal_tests.mjs` (new) | **40/40** | `docs/evidence/local_wk32_proposal_tests.txt` |
| `tests.mjs` (core database behaviour) | **99/99** | — |
| `security_focus.mjs` | Matches the documented expectations: tampering attempts T1–T4 are blocked; the operator path (O1, O2) works | — |
| Frontend (`vitest`) | 502/502, unchanged since the Map commit | — |

## What wk32 was verified to do
- **24-hour limit:** 25 h and 3 h are rejected; 24 h is accepted and ends exactly 24 h after start. A table constraint blocks a row longer than 24 h even for operator writes (D1–D6).
- **At least 5 volunteers per public area:** 4 active volunteers in an area return nothing; 5 return one count with only `area_lat`, `area_lng` and `volunteers`. When one volunteer stops, the area drops below 5 and disappears (K2, K3, X2).
- **Exact location only for authorized organization members:**
  - Only a volunteer with a *confirmed* signup can share for a shift. Waitlisted volunteers and volunteers with no signup are refused.
  - Only members of the organization running the shift can read the exact position, from 1 h before the shift until it ends.
  - Other organizations, volunteers and anonymous visitors get nothing, and nothing is shown outside the shift window (S1–S9).
- **Stopping clears coordinates immediately:**
  - Stop nulls both the area and the exact position, and a stopped share cannot be resumed.
  - Pause drops the exact point at once.
  - An expired share cannot be updated, and the purge job clears expired shares (S10, X1–X7).
- **RLS and access:**
  - RLS is on, and the only policy is the owner's SELECT.
  - Direct insert, update and delete are denied. Anonymous visitors cannot read the table.
  - All 7 functions are `SECURITY DEFINER` with an empty `search_path` (A2–A6, P1–P3).
- **Privacy:**
  - A public-area share stores only a ~5 km area (0.05°), never an exact point.
  - Each person has at most one live share.
  - Organizations the volunteer applied to see only an area (A1, A7, O1–O3).
- **Rollback** removes the table, both types and all functions (R1).

## Fix made during testing
- The proposal revoked function access from `public` only. Supabase's default privileges also grant `EXECUTE` to `anon` and `authenticated`, which would have let any signed-in user run `purge_expired_location_shares()`. The revoke now also covers `anon` and `authenticated`, and X5/X6 prove that volunteers and anonymous visitors are denied.

## Needs real Supabase verification (before any approval to apply)
1. Apply on a Supabase branch or a disposable project, then run `get_advisors` (security and performance).
2. Confirm the real `auth.uid()` and PostgREST behaviour for the RPCs; the stub only emulates them.
3. Schedule `purge_expired_location_shares()` with pg_cron (or an Edge Function). This needs the extension and a schedule, which are not in the proposal. Reads already ignore expired rows, so privacy holds even if the purge runs late.
4. Regenerate the TypeScript types, then build the sharing bar UI and switch `SHARING_LIVE` on.
5. The migration names in the live project differ from the local files; reconcile them before using the Supabase CLI.

## Known limits (by design, documented)
- `applicant_location_areas` can show an area count of 1 to an organization the volunteer applied to. The volunteer opts into that audience explicitly.
- When the browser revokes location permission, the client must call stop; the server cannot detect it.
