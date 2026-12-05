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
  return (await downloadFile(url, fetchFn)).data
}

/** Videos take longer to download than images. */
const VIDEO_DOWNLOAD_TIMEOUT_MS = 5 * 60_000

/**
 * Download a file with its content type (without parameters, lowercase).
 * Fails past `maxBytes`, with the limit in the message.
 */
export async function downloadFile(
  url: string,
  fetchFn: typeof fetch = fetch,
  { maxBytes = MAX_DOWNLOAD_BYTES, video = false } = {},
): Promise<{ data: Uint8Array<ArrayBuffer>; contentType: string }> {
  const timeout = video ? VIDEO_DOWNLOAD_TIMEOUT_MS : DOWNLOAD_TIMEOUT_MS
  const res = await fetchFn(url, { signal: AbortSignal.timeout(timeout) })
  if (!res.ok) throw new Error(`Download failed (${res.status}): ${url}`)
  const tooLarge = () => new Error(`Larger than ${Math.floor(maxBytes / 1024 / 1024)} MB: ${url}`)
  if (Number(res.headers.get('content-length')) > maxBytes) throw tooLarge()
  const data = new Uint8Array(await res.arrayBuffer())
  if (data.byteLength > maxBytes) throw tooLarge()
  const contentType = (res.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase()
  return { data, contentType }
}

/** A video's MIME type: the server's, or one guessed from the extension. */
export function videoMimeType(url: string, contentType: string): string {
  if (contentType.startsWith('video/')) return contentType
  const ext = /\.(\w+)(?:[?#]|$)/.exec(url)?.[1]?.toLowerCase()
  if (ext === 'mov') return 'video/quicktime'
  if (ext === 'webm') return 'video/webm'
  return 'video/mp4'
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
