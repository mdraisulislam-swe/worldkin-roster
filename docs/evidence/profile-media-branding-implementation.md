# Profile, media & branding implementation

- **Date:** 2026-11-29 12:33 BDT
- **Branch:** `feature/applications-platform` (local)
- **Production / Supabase:** NOT changed. Nothing was pushed, merged or deployed, and no migration was applied.

## 1. Files changed

| Type | Files |
|---|---|
| New | `src/lib/media.ts`, `src/components/ImageUpload.tsx`, `src/components/CoverImage.tsx`, `src/lib/media.test.tsx`, `supabase/proposals/wk13_profile_media.sql` (+ `_rollback.sql`), `supabase/tests/local-pglite/wk13_proposal_tests.mjs`, `docs/evidence/local_wk13_proposal.txt` |
| Changed | `src/pages/ProfilePage.tsx`, `src/pages/OrgPlatformPages.tsx` (settings), `src/pages/OpportunityEditorPage.tsx`, `src/pages/OrganizationsPages.tsx`, `src/pages/OpportunityPage.tsx`, `src/pages/EventsPages.tsx`, `src/lib/events.ts`, `src/lib/platform.ts` (type only) |

## 2. Features

| Feature | State | Notes |
|---|---|---|
| Volunteer profile photo | **Works with the current database** | Choose → validate (PNG/JPEG/WebP, ≤ 2 MB, not empty) → preview → Save / Cancel; Change and Remove; "Uploading…" status (Supabase reports no byte progress); broken URL → initials fallback; the old file is deleted best-effort |
| Organization logo | **Works with the current database** | Same picker (square); remove sets `logo_url` to null |
| Blood group (A+ … O−, optional, private) | Built; **off** until wk13 | Card on `/me/profile`. Without the migration it says "awaiting approval" and **no request is made** (unit-tested) |
| Organization cover banner | Built; **off** until wk13 | Settings card. The public profile shows the uploaded cover, otherwise the cause band (`CoverImage`) |
| Event / opportunity banner | Built; **off** until wk13 | Editor card on create **and** edit; banner shown on the opportunity and event pages with a cause-band fallback. Creating without a banner is unchanged |
| Other profile fields (name, bio, skills, interests, location, languages, availability, private phone) | Already existed | Not duplicated; existing accounts are unaffected |

**Feature flag.** `MEDIA_V2_LIVE` in `src/lib/media.ts` (now `false`) keeps every read and write of the three new columns switched off. The live database doesn't have them yet, so today's build behaves exactly as before for those parts. After the migration is applied, set it to `true`.

## 3. Database changes proposed (NOT applied)

`supabase/proposals/wk13_profile_media.sql` — additive only:

| Column | Constraint | Grant |
|---|---|---|
| `profile_private.blood_group` | Check: one of the eight groups | INSERT/UPDATE (blood_group) |
| `organizations.cover_url` | Must be `https://<20-char ref>.supabase.co/storage/v1/object/public/avatars/<this org id>/<digits>.(png\|jpeg\|webp)` | UPDATE (cover_url) |
| `opportunities.banner_url` | Same pattern with the row's `org_id` folder | INSERT/UPDATE (banner_url) |

- **No new table, bucket or storage policy.**
- **Rollback:** drops the three columns.

## 4. Storage architecture & security

- **No change.** Images reuse the existing public `avatars` bucket and its wk07 policies.
- **Bucket limits:** 2 MB; PNG, JPEG and WebP only.
- **Who can write where:**
  - a user writes only into `<own uid>/`;
  - an **organization admin** writes only into `<org id>/`;
  - signed-in users can list only folders they may write to;
  - anonymous visitors can read by URL but cannot list.
- **Private documents** stay in the private `org-docs` bucket, which is untouched.
- **Path manipulation:** upload paths are built in code (`<folder>/<timestamp>.<ext>`). The database check rejects any URL outside the row's own organization folder, external URLs, other extensions and `../` paths (local tests C2, C3, E2, E4).

## 5. Authorization checks (server-side; the client UI is convenience only)

| Rule | Enforced by | Local test |
|---|---|---|
| Blood group readable only by owner + platform admins | Existing `profile_private_select` RLS | B2, B4–B7 PASS |
| Nobody else can change it | `profile_private_update` RLS (0 rows) | B8 PASS |
| Only that organization's admins change logo / cover | `organizations_update_admin` RLS + storage folder rule | C4, C5 PASS |
| Banner only by that organization's staff, only within its own folder | `opportunities_update_staff` RLS + URL check; upload needs org admin (storage) | E1–E4 PASS |
| No RPC or view exposes `profile_private` | Grep of all migrations: only table definition and policies reference it | PASS |

## 6. Tests and results

| Check | Result |
|---|---|
| Type-check (`tsc -b`) | PASS |
| Lint (oxlint) | PASS (0 warnings) |
| Unit tests | PASS 151/151 (9 new in `media.test.tsx`; all existing tests unchanged and passing) |
| Production build | PASS |
| Proposal on local PGlite | PASS 23/23 (`docs/evidence/local_wk13_proposal.txt`; first run 20/23 because of a wrong column list in the test itself — fixed, rerun once) |
| Browser check of the new profile / settings / editor UI | **NOT VERIFIED** — these pages need a signed-in session; only render tests ran |
| Real upload to Storage | **NOT VERIFIED** — no write to Production was allowed |
| Preview / Production | NOT RUN (not pushed) |

## 7. Remaining audit findings (unchanged by this task)

| Level | Findings |
|---|---|
| HIGH | H-1 Production auth verification · H-2 organizer isolation / non-admin browser proof · H-3 video |
| MEDIUM | M-1 leaked-password protection · M-2 CSP · M-3 27 unindexed foreign keys · M-4 emergency migration |
| LOW | L-1 `shares_org_with` · L-2 bundle · L-3 map tiles · L-4 small UI items · L-5 unused indexes |

- **Could be done safely in local code (separately):** L-2, L-4, and the CSP header text (M-2; it still needs a deploy).
- **Need your approval:** H-1, H-2, M-1, M-3, M-4, L-1, L-3.

## 8. Production risks

| Risk | Mitigation |
|---|---|
| A **public** bucket holds profile photos, logos and banners: anyone with the URL can view them | Intended for public branding. Volunteers should only upload a photo they are happy to share. Private documents remain in `org-docs` |
| Removing an image deletes the old file **best-effort**; a failed delete leaves an unreferenced file | Harmless |
| Coordinators can edit opportunities but cannot upload banners (storage allows only org admins); the UI says so | Expected |
| Enabling the flag **before** applying the migration would make those queries fail | Apply the migration first, then switch the flag |

## 9. Manual approval required

1. Review and apply `supabase/proposals/wk13_profile_media.sql`, then set `MEDIA_V2_LIVE = true`.
2. Push, merge and deploy.
3. A signed-in browser check of the photo, logo, banner and blood group flows on Preview after the migration.
