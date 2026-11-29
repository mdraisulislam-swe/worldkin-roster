import { describe, expect, it } from 'vitest'
import { applyRobotsMeta, robotsFor } from './seo'

describe('robotsFor', () => {
  it('marks workspace and account routes noindex, nofollow', () => {
    for (const p of ['/me', '/me/profile', '/me/certificate/abc', '/dashboard', '/orgs', '/orgs/new',
      '/org/11111111-2222-3333-4444-555555555555', '/org/x/settings', '/admin', '/admin/users',
      '/signin', '/login', '/signup', '/join', '/forgot-password', '/verify-email', '/auth/reset', '/auth/confirmed', '/ME/', '/admin/']) {
      expect(robotsFor(p), p).toBe('noindex, nofollow')
    }
  })
  it('leaves public routes (including look-alike prefixes) without a tag', () => {
    for (const p of ['/', '/explore', '/events', '/events/abc', '/organizations', '/organizations/dhaka-food-relief',
      '/opportunities/abc', '/map', '/emergency', '/media', '/memories', '/administer', '/joinery', '/authors']) {
      expect(robotsFor(p), p).toBeNull()
    }
  })
})

describe('applyRobotsMeta', () => {
  // Minimal <head> stub: enough DOM for add / update / remove.
  function fakeDoc() {
    const nodes: { name: string; content: string; remove: () => void }[] = []
    const head = {
      querySelector: () => nodes[0] ?? null,
      appendChild: (n: (typeof nodes)[number]) => { nodes.push(n) },
    }
    const doc = {
      head,
      createElement: () => { const n = { name: '', content: '', remove: () => { nodes.splice(nodes.indexOf(n), 1) } }; return n },
    }
    return { doc: doc as unknown as Document, nodes }
  }
  it('adds, updates and removes a single tag when moving between private and public routes', () => {
    const { doc, nodes } = fakeDoc()
    applyRobotsMeta(doc, robotsFor('/admin'))
    expect(nodes).toHaveLength(1)
    expect(nodes[0]).toMatchObject({ name: 'robots', content: 'noindex, nofollow' })
    applyRobotsMeta(doc, robotsFor('/me'))
    expect(nodes).toHaveLength(1) // no duplicate tag
    applyRobotsMeta(doc, robotsFor('/explore'))
    expect(nodes).toHaveLength(0) // public page: tag removed
    applyRobotsMeta(doc, robotsFor('/'))
    expect(nodes).toHaveLength(0)
  })
})
