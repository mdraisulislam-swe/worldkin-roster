# Homepage images and content — 2026-12-08

## Current state (owner brief "Official homepage publication & realistic image system")

- No demo/sample content is shown publicly. Demo event card and demo stories were removed.
  - Upcoming events: real records only; with none in 30 days the existing empty state shows.
  - Stories & Insights: real `STORIES` only; with none published the section is not rendered.
  - `src/lib/stories.sample.ts` remains as a labelled **test fixture** only (not imported by app code).
- Opportunity and event cards use the uploaded `banner_url` when present. Otherwise they show a licensed
  photo for the card's **cause** (`src/lib/causeImages.ts`). These are general illustrations of the cause,
  never presented as a picture of that organization or event.
- Decorative eyebrow lines above homepage section headings were removed (hero tagline kept).

## Images (self-hosted, downloaded with owner approval from images.unsplash.com)

All are free photos under the [Unsplash License](https://unsplash.com/license) (free commercial use,
attribution not required; credit kept here). None is marked Unsplash+ or AI-generated on its page.
Each is 900×600 WebP (`fit=crop`, quality 66), 29–177 KB, 13 files ≈ 1.15 MB, lazy-loaded.

| File (public/home/causes/) | Cause(s) | Photographer | Source |
|---|---|---|---|
| humanitarian.webp | humanitarian; clothing/winter titles | Luba Glazunova | https://unsplash.com/photos/jpa1f7Vn44M |
| disaster-response.webp | disaster_response | Kelly Sikkema | https://unsplash.com/photos/_whs7FPfkwQ |
| refugee-support.webp | refugee_support | Salah Darwish | https://unsplash.com/photos/MH7AVzl97AM |
| food-security.webp | food_security; food titles | Ismael Paramo | https://unsplash.com/photos/Cns0h4ypRyA |
| language-support.webp | interpreting/hotline/language titles; refugee_support (2nd) | Petr Macháček | https://unsplash.com/photos/BeVGrXEktIk |
| education-2.webp | education (2nd); teaching/school titles | Quilia | https://unsplash.com/photos/zFSo6bnZJTw |
| health.webp | health | Nappy | https://unsplash.com/photos/dcBO4nt4MRE |
| education.webp | education | Adam Winger | https://unsplash.com/photos/UFG04g43hqs |
| environment.webp | environment | Vitaly Gariev | https://unsplash.com/photos/jgRfl2R4mUs |
| climate.webp | climate | Jonathan Kemper | https://unsplash.com/photos/CbZh3kaPxrE |
| community-development.webp | community_development | Haberdoedas | https://unsplash.com/photos/UAVXHBmVDOQ |
| social-welfare.webp | social_welfare | Hannah Busing | https://unsplash.com/photos/Zyx1bK9mqmA |
| other.webp | other | Quilia | https://unsplash.com/photos/qo6_mo9dsYg |
| public/og-image.jpg (1200×630) | social preview | Haberdoedas | https://unsplash.com/photos/UAVXHBmVDOQ |

Selection (`pickCardPhotos` in src/lib/causeImages.ts): words in the card title pick the most fitting photo first
(e.g. "Remote hotline interpreters" → language-support), then the cause's photos; within one list a photo is not
reused while another relevant one remains. 2026-12-08 refinement replaced the two photos that showed commercial
brand labels (owner-approved downloads). refugee-support is a real camp photograph used only as a general cause
illustration.

## Retiring / replacing

Uploaded organization/event banners replace these automatically per card (see `CoverImage` `fallback` and
`EventCard`). Replace `public/og-image.jpg` with an owned brand image when available.
