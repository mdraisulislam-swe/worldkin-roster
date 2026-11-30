import { describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'

vi.mock('./supabase', () => ({ db: () => { throw new Error('no network in tests') } }))

import { BLOOD_GROUPS, MEDIA_V2_LIVE, avatarsPath, getMyBloodGroup, isBloodGroup } from './media'
import { validateImage } from './imageClean'
import { ImageUpload } from '../components/ImageUpload'
import { CoverImage } from '../components/CoverImage'

const f = (type: string, size: number) => ({ type, size })

describe('validateImage', () => {
  it('accepts PNG, JPEG and WebP up to 2 MB', () => {
    for (const t of ['image/png', 'image/jpeg', 'image/webp']) expect(validateImage(f(t, 1024))).toBeNull()
    expect(validateImage(f('image/png', 2 * 1024 * 1024))).toBeNull()
  })
  it('rejects other types, empty and oversized files', () => {
    expect(validateImage(f('image/svg+xml', 10))).toMatch(/PNG, JPEG or WebP/)
    expect(validateImage(f('image/gif', 10))).toMatch(/PNG, JPEG or WebP/)
    expect(validateImage(f('application/pdf', 10))).toMatch(/PNG, JPEG or WebP/)
    expect(validateImage(f('image/png', 0))).toMatch(/empty/)
    expect(validateImage(f('image/png', 2 * 1024 * 1024 + 1))).toMatch(/2 MB/)
    expect(validateImage(null)).toMatch(/Choose/)
  })
})

describe('avatarsPath', () => {
  const id = '11111111-2222-3333-4444-555555555555'
  it('extracts the folder/file path of a public avatars URL', () => {
    expect(avatarsPath(`https://abc.supabase.co/storage/v1/object/public/avatars/${id}/1764230400000.webp`)).toBe(`${id}/1764230400000.webp`)
  })
  it('refuses other buckets, external hosts and path traversal', () => {
    expect(avatarsPath(`https://abc.supabase.co/storage/v1/object/public/org-docs/${id}/a.pdf`)).toBeNull()
    expect(avatarsPath('https://evil.example/x.png')).toBeNull()
    expect(avatarsPath(`https://abc.supabase.co/storage/v1/object/public/avatars/${id}/../other/x.png`)).toBeNull()
    expect(avatarsPath('not a url')).toBeNull()
    expect(avatarsPath(null)).toBeNull()
  })
})

describe('blood group', () => {
  it('has exactly the eight ABO/Rh groups', () => {
    expect([...BLOOD_GROUPS]).toEqual(['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'])
    expect(isBloodGroup('AB-')).toBe(true)
    expect(isBloodGroup('Z+')).toBe(false)
    expect(isBloodGroup('')).toBe(false)
  })
  it('is never requested while the migration is not applied', async () => {
    expect(MEDIA_V2_LIVE).toBe(false)
    await expect(getMyBloodGroup('u1')).resolves.toBeNull() // db() would throw if it were called
  })
})

describe('ImageUpload / CoverImage', () => {
  const noop = async () => 'none' as const
  it('shows the fallback and an Upload action when there is no image', () => {
    const html = renderToStaticMarkup(<ImageUpload label="Photo" shape="round" url={null} onSave={noop} onRemove={noop} fallback={<span>AB</span>} />)
    expect(html).toContain('Upload photo')
    expect(html).toContain('AB')
    expect(html).not.toContain('Remove')
    expect(html).toContain('accept="image/png,image/jpeg,image/webp"')
  })
  it('shows Change and Remove for an existing image', () => {
    const html = renderToStaticMarkup(<ImageUpload label="Logo" shape="square" url="https://x.supabase.co/a.png" onSave={noop} onRemove={noop} fallback={null} />)
    expect(html).toContain('Change logo')
    expect(html).toContain('Remove')
    expect(html).toContain('src="https://x.supabase.co/a.png"')
  })
  it('CoverImage falls back to the cause band without a URL', () => {
    expect(renderToStaticMarkup(<CoverImage url={null} cause="education" className="h-10" />)).not.toContain('<img')
    expect(renderToStaticMarkup(<CoverImage url="https://x.supabase.co/b.webp" cause="education" className="h-10" />)).toContain('<img')
  })
})
