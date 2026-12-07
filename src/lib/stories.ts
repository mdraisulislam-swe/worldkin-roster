/**
 * Stories & Insights shown on the home page. Empty until the Worldkin team publishes real articles with authorized images.
 * While empty, the home page hides the section — never invented titles, people or quotes.
 */
export type Story = {
  id: string
  category: string
  title: string
  excerpt: string
  /** Authorized image URL (self-hosted or the organization's own). Without one, a neutral placeholder is drawn. */
  image?: string
  /** Descriptive alt text for `image`. */
  imageAlt?: string
  /** Named author, only with their consent. */
  author?: string
  /** Where "Read article" goes: an internal path or an official external URL. */
  href: string
  /** ISO date of publication. */
  published: string
  readMinutes?: number
  /** Dev-only fixtures set this; real stories never do. */
  sample?: true
}

export const STORIES: Story[] = []
