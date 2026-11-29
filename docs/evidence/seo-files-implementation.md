# SEO files — robots.txt and sitemap.xml

- **Date:** 2026-11-29 13:31 BDT
- **Branch:** `feature/applications-platform` (local commit). Not pushed or deployed; Production unchanged.

## Files changed

| File | Change |
|---|---|
| `public/robots.txt` | New |
| `public/sitemap.xml` | New |
| This report | New |

No application code, Vercel config, database or Supabase change. `public/googlef9a481ad8c161220.html` is preserved.

## robots.txt

- `Allow: /`
- Disallows the signed-in workspaces and account callbacks: `/me`, `/dashboard`, `/orgs`, `/org/`, `/admin`, `/auth/`, `/verify-email`.
- `Sitemap: https://worldkin-roster.vercel.app/sitemap.xml`
- The file states it is **not** access control. Private pages stay protected by sign-in, route guards and RLS.

## sitemap.xml (6 URLs — static public routes from `src/app/router.tsx`)

`/`, `/explore`, `/events`, `/organizations`, `/map`, `/emergency`

| Left out | Reason |
|---|---|
| `/media` | Content is "video not published yet" placeholders (thin) — add once real videos exist |
| `/opportunities/:id`, `/events/:id`, `/organizations/:slug` | Database-driven; no build-time data source, and no URLs were invented |
| `/signin`, `/signup`, `/join`, `/forgot-password`, `/auth/*`, `/verify-email`, `/me/*`, `/org/*`, `/orgs`, `/admin/*` | Auth and private routes |

## Checks

| Check | Result |
|---|---|
| `vite build` | PASS |
| `dist/robots.txt`, `dist/sitemap.xml`, `dist/googlef9a481ad8c161220.html` byte-identical to `public/` | PASS |
| Sitemap strict XML parse (PowerShell `[xml]`) | PASS (root `urlset`, 6 urls) |
| Sitemap namespace 0.9, UTF-8 declaration, unique absolute HTTPS production URLs, every path a real router route | PASS |
| Served on Production | NOT VERIFIED (not deployed). Vercel serves real files before the SPA rewrite, so no `vercel.json` change is needed |

## Metadata and noindex (recommendation only — not implemented)

- **Today:** `AppShell.tsx` sets `document.title` only. There is no `<meta name="robots">` and no SEO dependency.
- **Recommended:** a small effect in `AppShell` that adds `<meta name="robots" content="noindex">` on `/me`, `/org`, `/orgs`, `/admin`, `/dashboard`, `/signin`, `/signup`, `/join`, `/forgot-password`, `/auth/*` and `/verify-email` (no new package).
- **Caveat:** crawlers obey `noindex` only on pages they are **allowed** to crawl. If `noindex` is added for `/signin` etc., keep those paths crawlable (they are not disallowed in `robots.txt`).

## Remaining limitations

1. No dynamic sitemap for opportunities, events and organizations. That would need a build or server step reading published rows via the public RPCs.
2. `lastmod` is omitted (no reliable per-page date).
3. After deploy: submit the sitemap in Search Console.
