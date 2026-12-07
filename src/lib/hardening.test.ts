/** Regression tests for the launch hardening: error text, security headers. */
import { describe, expect, it } from 'vitest'
import { toAppError } from './errors'
import { ALLOWED_SUPABASE_URLS } from './env'
import vercel from '../../vercel.json?raw'
import html from '../../index.html?raw'

describe('database errors', () => {
  it('never shows text that names tables or columns', () => {
    for (const code of ['42703', '42P01', '22P02', 'P0001', 'XX000', 'PGRST204', 'PGRST202']) {
      const e = toAppError({ code, message: 'column profile_private.secret_note does not exist' })
      expect(e.message).toBe('Something went wrong. Please try again.')
      expect(e.code).toBe(code)
    }
  })
  it('keeps known messages and helpful sign-in messages', () => {
    expect(toAppError({ code: 'P0001', message: 'WK_SHIFT_FULL' }).message).toMatch(/full/)
    expect(toAppError({ code: '42501', message: 'permission denied for table x' }).message).toBe('You do not have permission to do that.')
    expect(toAppError({ code: 'weak_password', message: 'Password should be at least 10 characters.' }).message).toBe('Password should be at least 10 characters.')
    expect(toAppError(new Error('Choose a smaller image.')).message).toBe('Choose a smaller image.')
  })
})

describe('security headers', () => {
  const all = (JSON.parse(vercel) as { headers: { source: string; headers: { key: string; value: string }[] }[] }).headers.find((h) => h.source === '/(.*)')!.headers
  const csp = new Map(all.find((h) => h.key === 'Content-Security-Policy')!.value.split('; ').map((d) => { const [k, ...v] = d.split(' '); return [k, v] as const }))
  it('allow no inline or foreign script and no framing', () => {
    expect(csp.get('script-src')).toEqual(["'self'"])
    expect(csp.get('object-src')).toEqual(["'none'"])
    expect(csp.get('frame-ancestors')).toEqual(["'none'"])
    expect(csp.get('base-uri')).toEqual(["'self'"])
    expect(html).not.toMatch(/<script(?![^>]*\bsrc=)/)
  })
  it('allow requests only to this site and the Worldkin projects (production and staging)', () => {
    expect(csp.get('connect-src')).toEqual([
      "'self'",
      ...ALLOWED_SUPABASE_URLS.flatMap((u) => [u, u.replace('https', 'wss')]),
    ])
    expect([...csp.values()].flat()).not.toContain('*')
  })
  it('keep the earlier headers', () => {
    for (const k of ['X-Content-Type-Options', 'Referrer-Policy', 'X-Frame-Options', 'Permissions-Policy']) expect(all.map((h) => h.key)).toContain(k)
  })
})
