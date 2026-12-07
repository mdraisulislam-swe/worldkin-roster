/**
 * TEST FIXTURES ONLY (since 2026-12-08 the public home page shows real stories only; this file is not imported by
 * app code). Every card is labelled as a demo; no real authors, dates, quotations, organizations or claims.
 */
import type { Story } from './stories'

export const SAMPLE_STORIES: Story[] = [
  { id: 's1', sample: true, category: 'Getting started', title: 'Finding Your Place in a New Community', published: '', readMinutes: 5, href: '/',
    image: '/home/causes/community-development.webp', imageAlt: 'People talking and tending plants in a community garden beside a greenhouse',
    excerpt: 'Demo summary for a guide about settling into a new place through volunteering. Preview text; not a published article.' },
  { id: 's2', sample: true, category: 'Volunteer guide', title: 'The Questions Worth Asking Before You Volunteer', published: '', readMinutes: 4, href: '/',
    image: '/home/causes/food-security.webp', imageAlt: 'Volunteers in gloves sorting canned food and fresh produce at a donation table',
    excerpt: 'Demo summary for a checklist of questions to ask an organization. Preview text; not a published article.' },
  { id: 's3', sample: true, category: 'Community spaces', title: 'Small Steps Toward Shared Spaces', published: '', readMinutes: 3, href: '/',
    image: '/home/causes/other.webp', imageAlt: 'Three people planting flowers in a bed beside a brick wall',
    excerpt: 'Demo summary for practical ideas on caring for shared spaces. Preview text; not a published article.' },
]
