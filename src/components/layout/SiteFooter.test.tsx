import { describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'

vi.mock('../../lib/siteContent', async (orig) => {
  const real = await orig<typeof import('../../lib/siteContent')>()
  return { ...real, SOCIAL_LINKS: {
    facebook: { label: 'Facebook', url: '' },
    instagram: { label: 'Instagram', url: 'http://insecure.example' },
    linkedin: { label: 'LinkedIn', url: 'https://www.linkedin.com/company/example-fixture' },
    youtube: { label: 'YouTube', url: 'https://www.youtube.com/@example-fixture' },
    xbrand: { label: 'X', url: '' },
  } }
})

import { SiteFooter } from './SiteFooter'

describe('SiteFooter social links', () => {
  it('shows only configured https channels, in order, opening safely in a new tab', () => {
    const html = renderToStaticMarkup(<MemoryRouter><SiteFooter /></MemoryRouter>)
    expect(html).toContain('Connect with Worldkin')
    expect(html.indexOf('linkedin.com')).toBeLessThan(html.indexOf('youtube.com'))
    expect(html).not.toContain('insecure.example')
    expect(html).not.toMatch(/Worldkin on (Facebook|Instagram|X)\b/)
    expect(html.match(/target="_blank" rel="noreferrer noopener" aria-label="Worldkin on/g)?.length).toBe(2)
    expect(html).toContain('href="/explore"')
  })
})
