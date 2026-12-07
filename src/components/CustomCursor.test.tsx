import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { CustomCursor } from './CustomCursor'

describe('CustomCursor', () => {
  it('renders nothing until a fine, hover-capable pointer is detected (SSR / touch keep the native cursor)', () => {
    expect(renderToStaticMarkup(<CustomCursor />)).toBe('')
  })
})
