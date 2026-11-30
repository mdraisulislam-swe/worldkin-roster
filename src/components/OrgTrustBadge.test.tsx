import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import indexHtml from '../../index.html?raw'
import { buildMapPoints } from '../lib/mapPoints'
import { isDemoOrg, orgTrust } from '../lib/orgTrust'
import type { OrgCard } from '../lib/platform'
import { OrgCardView } from './cards'
import { OrgTrustBadge, OrgTrustNote } from './OrgTrustBadge'

const html = (name: string, status: string, compact = false) => renderToStaticMarkup(<OrgTrustBadge name={name} status={status} compact={compact} />)

describe('organization trust label', () => {
  it('recognizes demo names and nothing else', () => {
    expect(isDemoOrg('Dhaka Food Relief Network (Demo)')).toBe(true)
    expect(isDemoOrg('Relief (demo) ')).toBe(true)
    expect(isDemoOrg('Policy (Demo-graphics) Lab')).toBe(false)
    expect(isDemoOrg('Relief (Demo) Trust')).toBe(false)
    expect(isDemoOrg('Democracy Watch')).toBe(false)
    expect(isDemoOrg('Group (Democratic)')).toBe(false)
    expect(isDemoOrg(null)).toBe(false)
  })
  it('demo always wins over an approved status; a name never grants a badge', () => {
    expect(orgTrust('Coastal (Demo)', 'verified')).toBe('demo')
    expect(orgTrust('Verified Approved Org', 'pending')).toBeNull()
    expect(orgTrust('Real Org', 'suspended')).toBeNull()
  })
  it('renders Demo or Approved, never Verified', () => {
    expect(html('Coastal (Demo)', 'verified')).toContain('>Demo<')
    expect(html('Coastal (Demo)', 'verified')).not.toMatch(/approved|verified/i)
    expect(html('Real Org', 'verified')).toContain('>Approved to publish<')
    expect(html('Real Org', 'verified', true)).toContain('>Approved<')
    expect(html('Real Org', 'verified')).not.toMatch(/verified/i)
    expect(html('Real Org', 'pending')).toBe('')
    expect(renderToStaticMarkup(<OrgTrustNote name="Real Org" status="verified" />)).toContain('has not confirmed registration or safeguarding')
  })
  it('organization cards use it', () => {
    const org = { id: '1', name: 'Coastal (Demo)', slug: 'coastal', cause: 'environment', org_type: 'ngo', city: null, country_code: 'BD', logo_url: null, published_opportunities: 0, review_count: 0, average_rating: null } as unknown as OrgCard
    const out = renderToStaticMarkup(<MemoryRouter><OrgCardView o={org} /></MemoryRouter>)
    expect(out).toContain('>Demo<')
    expect(out).not.toMatch(/verified/i)
  })
})

describe('map points', () => {
  it('mark demo organizations in the text shown in the list and popup', () => {
    const org = (name: string) => ({ id: name, name, slug: 's', city: 'Dhaka', country_code: 'BD', cause: 'environment', org_type: 'ngo', published_opportunities: 1 }) as unknown as OrgCard
    const { points } = buildMapPoints([], [], [org('Coastal (Demo)'), org('Real Org')])
    expect(points.map((p) => p.sub)).toEqual([expect.stringMatching(/^Demo · 1 open/), expect.stringMatching(/^1 open/)])
  })
})

describe('public wording', () => {
  it('never presents an organization as verified', () => {
    const sources = { ...import.meta.glob<string>(['../**/*.tsx', '../lib/*.ts', '!../**/*.test.*', '!../pages/Admin*'], { query: '?raw', import: 'default', eager: true }), 'index.html': indexHtml }
    expect(Object.keys(sources).length).toBeGreaterThan(30)
    const bad = Object.entries(sources).flatMap(([f, text]) => text.split('\n')
      .filter((l) => !/^\s*(\*|\/\/|\/\*)/.test(l) && /get verified|verified (by worldkin|organi[sz]ations?)|every organi[sz]ation is verified|organizations are verified/i.test(l)).map((l) => `${f}: ${l.trim()}`))
    expect(bad).toEqual([])
  })
})
