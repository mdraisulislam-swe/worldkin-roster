# Private-page SEO protection (robots meta)

- **Date:** 2026-11-29 13:34 BDT
- **Branch:** `feature/applications-platform` (local commit, on top of `eae4389`). Not pushed or deployed; no database or Supabase change.

## Changes

| File | Change |
|---|---|
| `src/lib/seo.ts` (new) | `robotsFor(pathname)` returns `noindex, nofollow` for `/me`, `/dashboard`, `/orgs`, `/org`, `/admin`, `/signin`, `/login`, `/signup`, `/join`, `/forgot-password`, `/verify-email`, `/auth` and their sub-paths (whole-segment match, so `/organizations` stays public). Public pages get `null`. `applyRobotsMeta()` adds, updates or **removes** a single `<meta name="robots">` |
| `src/components/layout/AppShell.tsx` | One `useEffect` on `pathname` calls `applyRobotsMeta(document, robotsFor(pathname))` (next to the existing title effect) |
| `public/robots.txt` | Removed the `Disallow` lines, so crawlers can fetch private and account pages and **see** their `noindex`. Kept `Allow: /` and the `Sitemap` line, with a comment explaining why |
| `src/lib/seo.test.ts` (new) | 3 focused tests |

**Unchanged:** `public/sitemap.xml` (the six URLs) and `public/googlef9a481ad8c161220.html` (verified with `git diff`), all routes, guards and auth. This is SEO only; access control is unchanged (sign-in, route guards, RLS).

## Test results

| Check | Result |
|---|---|
| Focused unit tests (`seo.test.ts` + layout tests) | PASS 20/20 (including `/memories`, `/administer`, `/joinery` and `/authors` staying public, and no duplicate tag) |
| Type-check, lint (changed files) | PASS |
| Production build; `robots.txt`, `sitemap.xml` and Google file byte-identical in `dist/` | PASS |
| **Browser (local preview, real build):** | |
| `/explore` (direct load) | PASS — no robots tag |
| click → `/signin` | PASS — `noindex, nofollow` |
| click → `/organizations` | PASS — tag removed |
| click → `/join` | PASS — `noindex, nofollow` |
| Back → `/organizations` | PASS — tag removed |
| `/admin` (direct, signed out → `/signin?next=/admin`) | PASS — `noindex, nofollow` |
| `/organizations/dhaka-food-relief` | PASS — no tag |
| `/` + served `robots.txt` | PASS — no tag; robots.txt has no `Disallow` and the correct `Sitemap` line |
| Production | NOT VERIFIED (not deployed) |

## Limitation

The tag is added by JavaScript after the app loads. Google renders JavaScript and reads it; crawlers that don't run JavaScript won't see it. Adding an `X-Robots-Tag: noindex` header per path in `vercel.json` would cover those, but needs a config change and a deploy, so it isn't done here.
