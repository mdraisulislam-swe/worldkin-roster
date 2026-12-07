import { describe, expect, it } from 'vitest'
import { PREVIEW_DEMO, demoAvailability, demoEvents, demoOpportunities, demoStories, isDemoId } from './previewDemo'
import { orgTrust } from './orgTrust'

describe('preview-only demo content', () => {
  it('is on exactly when the build points at the staging project', () => {
    expect(PREVIEW_DEMO).toBe(import.meta.env.VITE_SUPABASE_URL === 'https://grwjytlgqgvulwhhmenp.supabase.co')
  })
  it('is always labelled as demo and never shown as approved', () => {
    for (const o of demoOpportunities()) {
      expect(o.title).toMatch(/\(Demo\)$/)
      expect(orgTrust(o.org_name, 'verified')).toBe('demo')
      expect(isDemoId(o.id)).toBe(true)
      expect(demoAvailability(o.id)).toHaveLength(1)
    }
    for (const e of demoEvents()) {
      expect(e.opportunities?.organizations?.status).not.toBe('verified')
      expect(orgTrust(e.opportunities?.organizations?.name, e.opportunities?.organizations?.status)).toBe('demo')
    }
    expect(demoStories().every((s) => s.sample)).toBe(true)
  })
  it('only schedules future demo shifts', () => {
    const now = Date.now()
    for (const e of demoEvents(now)) expect(new Date(e.starts_at).getTime()).toBeGreaterThan(now)
  })
})
