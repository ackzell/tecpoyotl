import sharp from 'sharp'
import { describe, expect, it } from 'vite-plus/test'

import { prepareImage } from './media'

/** Random pixels compress badly, so these images are big. */
async function noise(width: number, height: number, format: 'png' | 'jpeg' | 'tiff') {
  const pixels = Buffer.alloc(width * height * 3)
  let x = 2463534242 // xorshift32
  for (let i = 0; i < pixels.length; i++) {
    x ^= x << 13
    x ^= x >>> 17
    x ^= x << 5
    pixels[i] = x & 0xff
  }
  return new Uint8Array(
    await sharp(pixels, { raw: { width, height, channels: 3 } })
      .toFormat(format)
      .toBuffer(),
  )
}

describe('prepareImage', () => {
  it('keeps an image that already fits, byte for byte', async () => {
    const input = await noise(40, 30, 'png')
    const image = await prepareImage(input, 1_000_000)
    expect(image.data).toBe(input)
    expect(image).toMatchObject({ mimeType: 'image/png', width: 40, height: 30 })
  })

  it('shrinks a large image under the limit as JPEG, keeping its shape', async () => {
    const input = await noise(1600, 1200, 'png')
    expect(input.byteLength).toBeGreaterThan(1_000_000)
    const image = await prepareImage(input, 200_000)
    expect(image.data.byteLength).toBeLessThanOrEqual(200_000)
    expect(image.mimeType).toBe('image/jpeg')
    expect(image.width / image.height).toBeCloseTo(4 / 3, 1)
    const meta = await sharp(image.data).metadata()
    expect([meta.width, meta.height]).toEqual([image.width, image.height])
  })

  it('converts formats platforms may not take', async () => {
    const image = await prepareImage(await noise(20, 20, 'tiff'), 1_000_000)
    expect(image.mimeType).toBe('image/jpeg')
  })

  it('reports width and height as displayed when EXIF rotates the image', async () => {
    const input = new Uint8Array(
      await sharp(await noise(40, 30, 'jpeg'))
        .withMetadata({ orientation: 6 })
        .toBuffer(),
    )
    expect(await prepareImage(input, 1_000_000)).toMatchObject({ width: 30, height: 40 })
  })

  it('rejects data that is not an image', async () => {
    await expect(prepareImage(new TextEncoder().encode('hello'), 1_000)).rejects.toThrow()
  })
})
