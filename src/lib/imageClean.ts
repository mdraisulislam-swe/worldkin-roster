import { AppError } from './errors'

/**
 * Photos can carry the place and device they were taken with (EXIF, XMP, IPTC). Every public image is
 * redrawn in the browser before upload, which keeps only the pixels, and the result is then checked:
 * a file that still has metadata, or cannot be read, is never uploaded.
 */
export const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const
export const IMAGE_MAX_BYTES = 2 * 1024 * 1024
export const IMAGE_MAX_SIDE = 1600
const MAX_PIXELS = 50_000_000
const QUALITY = 0.9

/** Same limits as the `avatars` bucket (2 MB; PNG, JPEG, WebP). Returns an error message or null. */
export function validateImage(file: Pick<File, 'type' | 'size'> | null | undefined): string | null {
  if (!file) return 'Choose an image.'
  if (!(IMAGE_TYPES as readonly string[]).includes(file.type)) return 'Use a PNG, JPEG or WebP image.'
  if (file.size === 0) return 'This file is empty.'
  if (file.size > IMAGE_MAX_BYTES) return 'Images must be 2 MB or smaller.'
  return null
}

const ascii = (b: Uint8Array, at: number, n: number) => String.fromCharCode(...b.subarray(at, at + n))

/** The real type from the file's first bytes; the name and the browser's type can be wrong. */
export function sniffImageType(b: Uint8Array): (typeof IMAGE_TYPES)[number] | null {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg'
  if (b[0] === 0x89 && ascii(b, 1, 7) === 'PNG\r\n\x1a\n') return 'image/png'
  if (ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WEBP') return 'image/webp'
  return null
}

/** True when the file carries metadata, or is too malformed to be sure that it does not. */
export function hasImageMetadata(b: Uint8Array): boolean {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength)
  const type = sniffImageType(b)
  if (type === 'image/jpeg') {
    let i = 2
    while (i + 4 <= b.length) {
      if (b[i] !== 0xff) return true
      const marker = b[i + 1]
      if (marker === 0xff) { i++; continue } // padding
      if (marker === 0xda) return !(b[b.length - 2] === 0xff && b[b.length - 1] === 0xd9) // image data; nothing may follow its end
      // APP0 (JFIF), APP2 (colour profile) and APP14 (Adobe colour) describe pixels; other APPn and comments may identify.
      if (marker === 0xfe || (marker >= 0xe0 && marker <= 0xef && ![0xe0, 0xe2, 0xee].includes(marker))) return true
      const size = v.getUint16(i + 2)
      if (size < 2) return true
      if (marker === 0xe2 && ascii(b, i + 4, 11) !== 'ICC_PROFILE') return true
      i += 2 + size
    }
    return true
  }
  if (type === 'image/png') {
    const pixelChunks = ['IHDR', 'PLTE', 'IDAT', 'IEND', 'tRNS', 'gAMA', 'cHRM', 'sRGB', 'iCCP', 'sBIT', 'bKGD', 'pHYs', 'cICP']
    let i = 8
    while (i + 12 <= b.length) {
      const name = ascii(b, i + 4, 4)
      if (!pixelChunks.includes(name)) return true
      i += 12 + v.getUint32(i)
      if (name === 'IEND') return i !== b.length
    }
    return true
  }
  if (type === 'image/webp') {
    const end = 8 + v.getUint32(4, true)
    if (end !== b.length) return true
    let i = 12
    while (i + 8 <= end) {
      if (!['VP8 ', 'VP8L', 'VP8X', 'ALPH', 'ICCP'].includes(ascii(b, i, 4))) return true
      const size = v.getUint32(i + 4, true)
      i += 8 + size + (size % 2)
    }
    return i !== end
  }
  return true
}

/** Largest size that keeps the proportions; never enlarges. */
export function fitWithin(width: number, height: number, max = IMAGE_MAX_SIDE): { width: number; height: number } {
  const k = Math.min(1, max / Math.max(width, height))
  return { width: Math.max(1, Math.round(width * k)), height: Math.max(1, Math.round(height * k)) }
}

const unreadable = () => new AppError('This image could not be read. Try another PNG, JPEG or WebP file.', 'INVALID_FILE')

/** Redraws the image without metadata, at most IMAGE_MAX_SIDE pixels wide or high and 2 MB. Throws instead of returning the original. */
export async function cleanImage(file: File, maxSide = IMAGE_MAX_SIDE): Promise<File> {
  const problem = validateImage(file)
  if (problem) throw new AppError(problem, 'INVALID_FILE')
  const type = sniffImageType(new Uint8Array(await file.arrayBuffer()))
  if (!type) throw unreadable()

  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' }) // a rotated phone photo stays upright
  } catch {
    throw unreadable()
  }
  try {
    if (!bitmap.width || !bitmap.height || bitmap.width * bitmap.height > MAX_PIXELS) throw new AppError('This image has too many pixels. Use a smaller one.', 'INVALID_FILE')
    let max = maxSide
    for (let attempt = 0; attempt < 4; attempt++, max = Math.round(max * 0.7)) {
      const { width, height } = fitWithin(bitmap.width, bitmap.height, max)
      const canvas = document.createElement('canvas')
      canvas.width = width; canvas.height = height
      const ctx = canvas.getContext('2d')
      if (!ctx) throw unreadable()
      ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(bitmap, 0, 0, width, height)
      // A browser that cannot write WebP returns PNG; the type is read from the result, never assumed.
      const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, type, QUALITY))
      if (!blob) throw unreadable()
      const bytes = new Uint8Array(await blob.arrayBuffer())
      const made = sniffImageType(bytes)
      if (!made || hasImageMetadata(bytes)) throw new AppError('We could not remove private details (such as location) from this image, so it was not uploaded.', 'INVALID_FILE')
      if (blob.size <= IMAGE_MAX_BYTES) return new File([bytes], `image.${made.split('/')[1]}`, { type: made })
    }
    throw new AppError('This image is too large. Use a smaller one.', 'INVALID_FILE')
  } finally {
    bitmap.close()
  }
}
