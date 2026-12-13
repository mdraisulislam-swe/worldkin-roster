import { describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter, Route, Routes } from 'react-router'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import type { PublishedMedia } from '../lib/featuredVideo'

vi.mock('../lib/featuredVideo', async (orig) => ({ ...(await orig<typeof import('../lib/featuredVideo')>()), listPublishedMedia: vi.fn(async () => []) }))

import { GalleryPage, MediaDetailPage, MediaPage } from './MediaPages'
import { extraMedia, mediaSlots, mediaState } from '../lib/mediaLibrary'

const render = (ui: ReactNode, path = '/') => renderToStaticMarkup(
  <QueryClientProvider client={new QueryClient()}><MemoryRouter initialEntries={[path]}>{ui}</MemoryRouter></QueryClientProvider>,
)
const row = (p: Partial<PublishedMedia>): PublishedMedia => ({ id: 'm1', kind: 'video', title: 'Intro', description: null, youtube_id: 'dQw4w9WgXcQ', thumbnail_url: null, link_url: null, is_featured: false, ...p })

describe('media library', () => {
  it('fills the platform slot only from a published featured video', () => {
    expect(mediaSlots([]).map((s) => mediaState(s.url))).toEqual(['soon', 'soon', 'soon'])
    const slots = mediaSlots([row({ is_featured: true })])
    expect(mediaState(slots[0].url)).toBe('published')
    expect(mediaState(slots[1].url)).toBe('soon')
    expect(mediaState('https://example.com/x')).toBe('unavailable')
  })
  it('keeps the featured video out of the extra list', () => {
    expect(extraMedia([row({ is_featured: true }), row({ id: 'm2' })]).map((m) => m.id)).toEqual(['m2'])
  })
})

describe('Stories & media pages', () => {
  it('home never shows a play control without a real video and labels illustrative photos', () => {
    const html = render(<MediaPage />)
    expect(html).not.toContain('<iframe')
    expect(html).not.toContain('Play video')
    expect(html).toContain('Illustrative image')
    expect(html).toContain('Not available yet')
    expect(html.match(/Video not published yet/g)?.length).toBe(2)
  })
  it('details page for an unpublished slot shows a disabled Watch action and the outline', () => {
    const html = render(<Routes><Route path="/media/:id" element={<MediaDetailPage />} /></Routes>, '/media/volunteer')
    expect(html).toContain('Watch story · not available')
    expect(html).toMatch(/<button[^>]*disabled/)
    expect(html).toContain('Building your experience passport')
    expect(html).not.toContain('<iframe')
  })
  it('unknown ids are not available', () => {
    expect(render(<Routes><Route path="/media/:id" element={<MediaDetailPage />} /></Routes>, '/media/nope')).toContain('Video not available')
  })
  it('gallery labels every image as illustrative', () => {
    const html = render(<GalleryPage />)
    expect(html).toContain('not photographs of specific events')
    expect(html.match(/Illustrative image · Open/g)?.length).toBe(9)
  })
})
