/**
 * Photo and logo safety (review findings P1–P4, P6): metadata removal, safe deletion, honest messages,
 * confirmed saves. Fake database, Storage and browser drawing; no network.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import uploadSrc from '../components/ImageUpload.tsx?raw'
import orgSrc from '../pages/OrgPlatformPages.tsx?raw'
import editorSrc from '../pages/OpportunityEditorPage.tsx?raw'

const PUB = 'https://ekkvwgohpzliwbmjnrth.supabase.co/storage/v1/object/public/avatars/'
const fake = vi.hoisted(() => ({
  log: [] as string[],
  /** rows found by a reference check, by table.column */
  refs: {} as Record<string, unknown[]>,
  refError: null as unknown,
  updated: [{ id: 'x' }] as unknown[],
  updateError: null as unknown,
  uploadError: null as unknown,
  remove: ((paths: string[]) => ({ data: paths.map((name) => ({ name })), error: null })) as (paths: string[]) => { data: unknown; error: unknown },
  uploaded: null as Blob | null,
}))
vi.mock('./supabase', () => ({
  db: () => ({
    from: (table: string) => ({
      update: (v: Record<string, unknown>) => ({ eq: () => ({ select: async () => { fake.log.push(`update ${table} ${Object.keys(v).join()}`); return { data: fake.updateError ? null : fake.updated, error: fake.updateError } } }) }),
      select: () => ({ like: (column: string) => ({ limit: async () => { fake.log.push(`refs ${table}.${column}`); return fake.refError ? { data: null, error: fake.refError } : { data: fake.refs[`${table}.${column}`] ?? [], error: null } } }) }),
    }),
    storage: { from: (bucket: string) => ({
      getPublicUrl: (path: string) => ({ data: { publicUrl: PUB + path } }),
      upload: async (path: string, file: Blob) => { fake.log.push(`upload ${bucket}/${path.split('/')[0]}`); fake.uploaded = file; return { error: fake.uploadError } },
      remove: async (paths: string[]) => { fake.log.push(`remove ${paths.join()}`); return fake.remove(paths) },
    }) },
  }),
}))

const auth = vi.hoisted(() => ({ admin: false }))
vi.mock('../auth/AuthProvider', () => ({ useAuth: () => ({
  session: { user: { id: 'u1', email: 'a@example.org' } }, isPlatformAdmin: auth.admin, refresh: async () => {},
  profile: { id: 'u1', full_name: 'Test Person', skills: [], platform_role: auth.admin ? 'platform_admin' : 'user', avatar_url: null },
}) }))

import { ProfilePage } from '../pages/ProfilePage'
import { deleteOldImage, imageOutcome, removeImage, replaceImage, showMediaCard } from './media'
import { updateOrganizationPublic, updateProfileFull } from './platform'
import { IMAGE_MAX_BYTES, IMAGE_MAX_SIDE, cleanImage, fitWithin, hasImageMetadata, sniffImageType } from './imageClean'

const ME = '11111111-2222-3333-4444-555555555555'
const OTHER = '99999999-2222-3333-4444-555555555555'
const url = (folder: string, name = '1764230400000.webp') => `${PUB}${folder}/${name}`
const removals = () => fake.log.filter((l) => l.startsWith('remove'))

beforeEach(() => {
  Object.assign(fake, { log: [], refs: {}, refError: null, updated: [{ id: 'x' }], updateError: null, uploadError: null, uploaded: null, remove: (p: string[]) => ({ data: p.map((name) => ({ name })), error: null }) })
})
afterEach(() => vi.unstubAllGlobals())

// ---- small but structurally real files -------------------------------------------------------------
const bytes = (...parts: (string | number[])[]) => new Uint8Array(parts.flatMap((p) => (typeof p === 'string' ? [...p].map((c) => c.charCodeAt(0)) : p)))
const seg = (marker: number, body: string) => [0xff, marker, (body.length + 2) >> 8, (body.length + 2) & 255, ...[...body].map((c) => c.charCodeAt(0))]
const jpeg = (...segments: number[][]) => bytes([0xff, 0xd8], ...segments, [0xff, 0xda, 0, 2, 1, 2, 3, 0xff, 0xd9])
const chunk = (name: string, body = '') => bytes([0, 0, 0, body.length], name, body, [0, 0, 0, 0])
const png = (...chunks: Uint8Array[]) => bytes([0x89], 'PNG\r\n\x1a\n', ...chunks.map((c) => [...c]))
const riff = (...chunks: [string, string][]) => { const body = chunks.flatMap(([n, d]) => [...bytes(n, [d.length, 0, 0, 0], d, d.length % 2 ? [0] : [])]); return bytes('RIFF', [body.length + 4, 0, 0, 0], 'WEBP', body) }
const JFIF = seg(0xe0, 'JFIF\0')
const GPS = seg(0xe1, 'Exif\0\0MM GPS 23.81 90.41')

describe('P1: metadata is detected', () => {
  it.each([
    ['JPEG', jpeg(JFIF)], ['JPEG with colour profile', jpeg(JFIF, seg(0xe2, 'ICC_PROFILE\0x'))],
    ['PNG', png(chunk('IHDR', 'x'), chunk('IDAT', 'x'), chunk('IEND'))], ['WebP', riff(['VP8 ', 'abc'])],
  ])('%s with pixels only is clean', (_, b) => expect(hasImageMetadata(b)).toBe(false))
  it.each([
    ['JPEG EXIF', jpeg(JFIF, GPS)], ['JPEG XMP', jpeg(seg(0xe1, 'http://ns.adobe.com/xap/1.0/\0'))], ['JPEG IPTC', jpeg(seg(0xed, 'Photoshop'))],
    ['JPEG comment', jpeg(seg(0xfe, 'at home'))], ['JPEG second picture', jpeg(seg(0xe2, 'MPF\0'))], ['JPEG with data after the end', bytes([...jpeg(JFIF)], 'GPS')],
    ['PNG eXIf', png(chunk('IHDR', 'x'), chunk('eXIf', 'GPS'), chunk('IEND'))], ['PNG text', png(chunk('IHDR', 'x'), chunk('tEXt', 'place'), chunk('IEND'))],
    ['PNG with data after the end', bytes([...png(chunk('IHDR', 'x'), chunk('IEND'))], 'GPS')],
    ['WebP EXIF', riff(['VP8 ', 'abc'], ['EXIF', 'GPS'])], ['WebP XMP', riff(['VP8X', 'abcd'], ['XMP ', 'GPS'])],
    ['cut-off JPEG', jpeg(JFIF).slice(0, 8)], ['cut-off PNG', png(chunk('IHDR', 'x'))], ['unknown file', bytes('<svg onload=1>')],
  ])('%s is refused', (_, b) => expect(hasImageMetadata(b)).toBe(true))
  it('the real type comes from the content', () => {
    expect([jpeg(JFIF), png(), riff()].map(sniffImageType)).toEqual(['image/jpeg', 'image/png', 'image/webp'])
    expect(sniffImageType(bytes('<html>'))).toBeNull()
  })
  it('size: keeps proportions, never enlarges', () => {
    expect(fitWithin(4000, 3000)).toEqual({ width: IMAGE_MAX_SIDE, height: 1200 })
    expect(fitWithin(300, 200)).toEqual({ width: 300, height: 200 })
    expect(fitWithin(9000, 1)).toEqual({ width: IMAGE_MAX_SIDE, height: 1 })
  })
})

/** Fake browser drawing that returns `out` for each attempt. */
function browser(out: (Uint8Array | null)[], size = { width: 4000, height: 3000 }) {
  const made: string[] = []
  const close = vi.fn()
  const decode = vi.fn(async (_f: Blob, _o: unknown) => ({ ...size, close }))
  vi.stubGlobal('createImageBitmap', decode)
  vi.stubGlobal('document', { createElement: () => {
    const c = { width: 0, height: 0, getContext: () => ({ drawImage: () => {} }), toBlob: (cb: (b: Blob | null) => void, type: string) => {
      made.push(`${c.width}x${c.height} ${type}`)
      const b = out[Math.min(made.length, out.length) - 1]
      cb(b && new Blob([new Uint8Array(b)]))
    } }
    return c
  } })
  return { made, close, decode }
}
const file = (b: Uint8Array, type = 'image/jpeg') => new File([new Uint8Array(b)], 'IMG_home.jpg', { type })

describe('P1: every upload is redrawn and checked', () => {
  it('uploads the redrawn file, never the original', async () => {
    const { made, close, decode } = browser([jpeg(JFIF)])
    const clean = await cleanImage(file(jpeg(GPS)))
    expect(hasImageMetadata(new Uint8Array(await clean.arrayBuffer()))).toBe(false)
    expect(clean.name).toBe('image.jpeg')
    expect(made).toEqual(['1600x1200 image/jpeg'])
    expect(decode.mock.calls[0][1]).toEqual({ imageOrientation: 'from-image' })
    expect(close).toHaveBeenCalled()
  })
  it('the type follows the result when the browser cannot write WebP', async () => {
    browser([png(chunk('IHDR', 'x'), chunk('IEND'))])
    expect((await cleanImage(file(riff(['VP8 ', 'abc']), 'image/webp'))).type).toBe('image/png')
  })
  it('makes a large result smaller, and gives up instead of sending it', async () => {
    const big = bytes([...jpeg(JFIF, ...Array.from({ length: 40 }, () => seg(0xe0, 'x'.repeat(60000))))])
    expect(big.length).toBeGreaterThan(IMAGE_MAX_BYTES)
    const ok = browser([big, jpeg(JFIF)])
    await cleanImage(file(jpeg(JFIF)))
    expect(ok.made).toEqual(['1600x1200 image/jpeg', '1120x840 image/jpeg'])
    const never = browser([big])
    await expect(cleanImage(file(jpeg(JFIF)))).rejects.toThrow(/too large/)
    expect(never.made).toHaveLength(4)
  })
  it('refuses a result that still has metadata, an unreadable file, a false type and too many pixels', async () => {
    browser([jpeg(GPS)])
    await expect(cleanImage(file(jpeg(GPS)))).rejects.toThrow(/private details/)
    browser([null])
    await expect(cleanImage(file(jpeg(JFIF)))).rejects.toThrow(/could not be read/)
    await expect(cleanImage(file(bytes('<html>')))).rejects.toThrow(/could not be read/)
    await expect(cleanImage(file(jpeg(JFIF), 'image/svg+xml'))).rejects.toThrow(/PNG, JPEG or WebP/)
    browser([jpeg(JFIF)], { width: 10000, height: 10000 })
    await expect(cleanImage(file(jpeg(JFIF)))).rejects.toThrow(/too many pixels/)
    vi.stubGlobal('createImageBitmap', async () => { throw new Error('bad') })
    await expect(cleanImage(file(jpeg(JFIF)))).rejects.toThrow(/could not be read/)
  })
  it('nothing is uploaded, saved or deleted when cleaning fails', async () => {
    browser([jpeg(GPS)])
    const link = vi.fn()
    await expect(replaceImage(file(jpeg(GPS)), { folder: ME, kind: 'own', old: url(ME), link })).rejects.toThrow()
    expect(link).not.toHaveBeenCalled()
    expect(fake.log).toEqual([])
  })
})

describe('P2: only a file that is provably safe to delete is deleted', () => {
  it.each([
    ["a co-admin's own photo", url(OTHER)],
    ["another organization's file", url(OTHER, '1764230400001.png')],
    ['another website', `https://evil.example/storage/v1/object/public/avatars/${ME}/1764230400000.webp`],
    ['another bucket', url(ME).replace('/avatars/', '/org-docs/')],
    ['a file this app did not name', url(ME, 'contract.png')],
    ['a link with extra parts', `${url(ME)}?v=1`],
    ['an encoded path', url(ME).replace(`${ME}/`, `${ME}%2F`)],
    ['path traversal', `${PUB}${ME}/../${OTHER}/1764230400000.webp`],
  ])('keeps %s', async (_, u) => {
    for (const kind of ['shared', 'own'] as const) expect(await deleteOldImage(u, ME, kind)).toBe('kept')
    expect(removals()).toEqual([])
  })
  it('keeps a shared file that a logo or a profile still shows', async () => {
    for (const ref of ['organizations.logo_url', 'profiles.avatar_url']) {
      fake.refs = { [ref]: [{ id: 'y' }] }
      expect(await deleteOldImage(url(ME), ME, 'shared')).toBe('kept')
    }
    expect(removals()).toEqual([])
  })
  it('keeps it when the check itself fails', async () => {
    fake.refError = { message: 'x' }
    expect(await deleteOldImage(url(ME), ME, 'shared')).toBe('kept')
    expect(removals()).toEqual([])
  })
  it('deletes an unused organization file, after checking', async () => {
    expect(await deleteOldImage(url(ME), ME, 'shared')).toBe('deleted')
    expect(fake.log).toEqual(['refs organizations.logo_url', 'refs profiles.avatar_url', `remove ${ME}/1764230400000.webp`])
  })
  it('a person can always delete their own photo, whoever else points at it', async () => {
    fake.refs = { 'organizations.logo_url': [{ id: 'y' }] }
    expect(await deleteOldImage(url(ME), ME, 'own')).toBe('deleted')
  })
  it('no old file: nothing to do', async () => {
    expect(await deleteOldImage(null, ME, 'own')).toBe('none')
    expect(fake.log).toEqual([])
  })
})

describe('P3: success is claimed only for a confirmed deletion', () => {
  it.each([
    ['an error', () => ({ data: null, error: { message: 'x' } })], ['an empty list (refused by policy)', () => ({ data: [], error: null })],
    ['a different file', () => ({ data: [{ name: 'other' }], error: null })], ['an exception', () => { throw new Error('x') }],
  ])('%s is not a deletion', async (_, remove) => {
    fake.remove = remove
    expect(await deleteOldImage(url(ME), ME, 'own')).toBe('failed')
  })
  it('messages say what is true', () => {
    expect(imageOutcome('remove', 'deleted')).toEqual({ tone: 'success', text: 'Image removed.' })
    expect(imageOutcome('save', 'none')).toEqual({ tone: 'success', text: 'Image saved.' })
    for (const a of ['save', 'remove'] as const) {
      expect(imageOutcome(a, 'failed')).toMatchObject({ tone: 'warning', text: expect.stringMatching(/could not confirm .*may still be able to open/) })
      expect(imageOutcome(a, 'kept')).toMatchObject({ tone: 'warning', text: expect.stringMatching(/was not deleted/) })
    }
  })
  it('the component shows the reported outcome, not a fixed success text', () => {
    expect(uploadSrc).toContain("imageOutcome('save', old)")
    expect(uploadSrc).toContain("imageOutcome('remove', await onRemove())")
    expect(uploadSrc).not.toMatch(/Image (saved|removed)\./)
  })
})

describe('P4: a refused save is an error and keeps the previous file', () => {
  const change = (link: (u: string | null) => Promise<void>) => ({ folder: ME, kind: 'own' as const, old: url(ME), link })
  it('no changed row is an error', async () => {
    fake.updated = []
    await expect(updateProfileFull(ME, { avatar_url: null })).rejects.toThrow(/not saved/)
    await expect(updateOrganizationPublic(ME, { logo_url: null })).rejects.toThrow(/not saved/)
    fake.updated = [{ id: 'x' }]
    await expect(updateProfileFull(ME, {})).resolves.toBeUndefined()
    await expect(updateOrganizationPublic(ME, {})).resolves.toBeUndefined()
  })
  for (const [name, set] of [['refused (no row)', () => { fake.updated = [] }], ['failed', () => { fake.updateError = { message: 'x' } }]] as const) {
    it(`${name}: replacing and removing both reject and delete nothing`, async () => {
      browser([jpeg(JFIF)])
      set()
      const link = (u: string | null) => updateProfileFull(ME, { avatar_url: u })
      await expect(replaceImage(file(jpeg(JFIF)), change(link))).rejects.toThrow()
      await expect(removeImage(change(link))).rejects.toThrow()
      expect(removals()).toEqual([])
    })
  }
  it('a failed upload changes and deletes nothing', async () => {
    browser([jpeg(JFIF)])
    fake.uploadError = { message: 'x' }
    const link = vi.fn()
    await expect(replaceImage(file(jpeg(JFIF)), change(link))).rejects.toThrow()
    expect(link).not.toHaveBeenCalled()
    expect(removals()).toEqual([])
  })
  it('order: upload the cleaned file, save, then delete', async () => {
    browser([jpeg(JFIF)])
    expect(await replaceImage(file(jpeg(GPS)), change((u) => updateProfileFull(ME, { avatar_url: u })))).toBe('deleted')
    expect(fake.log).toEqual([`upload avatars/${ME}`, 'update profiles avatar_url', `remove ${ME}/1764230400000.webp`])
    expect(hasImageMetadata(new Uint8Array(await fake.uploaded!.arrayBuffer()))).toBe(false)
  })
})

describe('P6: cards about a pending database update', () => {
  it('only platform administrators see them while it is pending; everyone once it is live', () => {
    expect(showMediaCard(false)).toBe(false)
    expect(showMediaCard(true)).toBe(true)
    expect(showMediaCard(false, true)).toBe(true)
  })
  for (const admin of [false, true]) {
    it(`profile page, ${admin ? 'platform administrator: shown' : 'ordinary person: hidden'}`, () => {
      auth.admin = admin
      const qc = new QueryClient()
      qc.setQueryData(['my-phone', 'u1'], null)
      const html = renderToStaticMarkup(<QueryClientProvider client={qc}><MemoryRouter><ProfilePage /></MemoryRouter></QueryClientProvider>)
      expect(html).toContain('Test Person')
      expect(html.includes('awaiting approval')).toBe(admin)
      expect(html.includes('Blood group')).toBe(admin)
    })
  }
  it.each([['OrgPlatformPages', orgSrc, 'Card'], ['OpportunityEditorPage', editorSrc, 'BannerCard']])('%s uses the rule', (_, src, card) => {
    expect(src).toMatch(new RegExp(`showMediaCard\\(isPlatformAdmin\\) && <${card}\\b`))
  })
})
