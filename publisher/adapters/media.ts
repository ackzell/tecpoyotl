import sharp from 'sharp'

/** An image ready to upload. */
export interface PreparedImage {
  data: Uint8Array<ArrayBuffer>
  mimeType: string
  width: number
  height: number
}

/** Refuse downloads past this size: no image we post should be near it. */
const MAX_DOWNLOAD_BYTES = 50 * 1024 * 1024
const DOWNLOAD_TIMEOUT_MS = 30_000

/** Formats every platform we upload to accepts as they are. */
const KEEP_FORMATS: Record<string, string> = {
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
}

/** Download a URL's bytes, with a timeout and a size cap. */
export async function download(
  url: string,
  fetchFn: typeof fetch = fetch,
): Promise<Uint8Array<ArrayBuffer>> {
  const res = await fetchFn(url, { signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) })
  if (!res.ok) throw new Error(`Download failed (${res.status}): ${url}`)
  const length = Number(res.headers.get('content-length'))
  if (length > MAX_DOWNLOAD_BYTES) throw new Error(`Too large to download: ${url}`)
  const data = new Uint8Array(await res.arrayBuffer())
  if (data.byteLength > MAX_DOWNLOAD_BYTES) throw new Error(`Too large to download: ${url}`)
  return data
}

/**
 * Fit an image under `maxBytes`. Images that already fit, in a common
 * format, are kept byte for byte. Others are re-encoded as JPEG (EXIF
 * orientation applied), first at falling quality, then at smaller sizes.
 */
export async function prepareImage(
  input: Uint8Array<ArrayBuffer>,
  maxBytes: number,
): Promise<PreparedImage> {
  const meta = await sharp(input).metadata()
  if (!meta.width || !meta.height) throw new Error('Not an image, or an unreadable one')

  const keepAs = meta.format ? KEEP_FORMATS[meta.format] : undefined
  const rotated = (meta.orientation ?? 1) >= 5 // 90° turns swap width and height
  if (keepAs && input.byteLength <= maxBytes) {
    return {
      data: input,
      mimeType: keepAs,
      width: rotated ? meta.height : meta.width,
      height: rotated ? meta.width : meta.height,
    }
  }

  let longest = Math.min(Math.max(meta.width, meta.height), 2000)
  for (let pass = 0; pass < 8; pass++) {
    for (const quality of [85, 75, 65, 50]) {
      const { data, info } = await sharp(input)
        .rotate()
        .resize({ width: longest, height: longest, fit: 'inside', withoutEnlargement: true })
        .jpeg({ quality, mozjpeg: true })
        .toBuffer({ resolveWithObject: true })
      if (data.byteLength <= maxBytes) {
        return {
          data: new Uint8Array(data),
          mimeType: 'image/jpeg',
          width: info.width,
          height: info.height,
        }
      }
    }
    longest = Math.round(longest * 0.75)
  }
  throw new Error(`Could not shrink the image under ${maxBytes} bytes`)
}
