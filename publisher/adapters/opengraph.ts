/** What a link preview card shows. */
export interface LinkPreview {
  title: string
  description: string
  /** Absolute URL of the preview image, if the page names one. */
  image?: string
}

const FETCH_TIMEOUT_MS = 15_000
/** The `<head>` is all we need; don't read a huge page to the end. */
const MAX_HTML_BYTES = 1024 * 1024

/** Named entities a Spanish or English page is likely to use. */
const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: '\u00a0',
  hellip: '…',
  mdash: '—',
  ndash: '–',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
  laquo: '«',
  raquo: '»',
  iexcl: '¡',
  iquest: '¿',
  copy: '©',
  ntilde: 'ñ',
  Ntilde: 'Ñ',
  uuml: 'ü',
  Uuml: 'Ü',
}
for (const [vowel, char] of Object.entries({ a: 'á', e: 'é', i: 'í', o: 'ó', u: 'ú' })) {
  ENTITIES[`${vowel}acute`] = char
  ENTITIES[`${vowel.toUpperCase()}acute`] = char.toUpperCase()
}

function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, code: string) => {
    if (code[0] === '#') {
      const n =
        code[1] === 'x' || code[1] === 'X' ? parseInt(code.slice(2), 16) : Number(code.slice(1))
      return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : match
    }
    return ENTITIES[code] ?? ENTITIES[code.toLowerCase()] ?? match
  })
}

/** Attributes of one tag, names lowercased, values decoded. */
function attributes(tag: string): Record<string, string> {
  const attrs: Record<string, string> = {}
  for (const m of tag.matchAll(/([a-z:_-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/gi)) {
    attrs[m[1]!.toLowerCase()] = decodeEntities(m[2] ?? m[3] ?? m[4] ?? '')
  }
  return attrs
}

/**
 * Read a page's Open Graph title, description and image, falling back to
 * Twitter card tags, `<meta name="description">` and `<title>`. The image
 * URL is resolved against `pageUrl`.
 */
export function parseLinkPreview(html: string, pageUrl: string): LinkPreview {
  const meta = new Map<string, string>()
  for (const [tag] of html.matchAll(/<meta\b[^>]*>/gi)) {
    const attrs = attributes(tag)
    const key = (attrs.property ?? attrs.name)?.toLowerCase()
    const content = attrs.content?.trim()
    if (key && content && !meta.has(key)) meta.set(key, content)
  }
  const titleTag = html.match(/<title[^>]*>([^<]*)<\/title>/i)?.[1]

  const title =
    meta.get('og:title') ?? meta.get('twitter:title') ?? decodeEntities(titleTag ?? '').trim()
  const description =
    meta.get('og:description') ?? meta.get('twitter:description') ?? meta.get('description') ?? ''
  const rawImage =
    meta.get('og:image:secure_url') ??
    meta.get('og:image') ??
    meta.get('og:image:url') ??
    meta.get('twitter:image')

  let image: string | undefined
  if (rawImage) {
    try {
      const url = new URL(rawImage, pageUrl)
      if (url.protocol === 'https:' || url.protocol === 'http:') image = url.href
    } catch {
      // A broken image URL just means a card without a picture.
    }
  }
  return { title, description, image }
}

/** Fetch a page and read its preview. Throws if the page can't be fetched. */
export async function fetchLinkPreview(
  url: string,
  fetchFn: typeof fetch = fetch,
): Promise<LinkPreview> {
  const res = await fetchFn(url, {
    headers: { Accept: 'text/html', 'User-Agent': 'tecpoyotl (link preview)' },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  })
  if (!res.ok) throw new Error(`Link preview fetch failed (${res.status})`)
  const html = await readLimited(res, MAX_HTML_BYTES)
  return parseLinkPreview(html, res.url || url)
}

async function readLimited(res: Response, maxBytes: number): Promise<string> {
  if (!res.body) return res.text()
  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let html = ''
  let bytes = 0
  while (bytes < maxBytes) {
    const { done, value } = await reader.read()
    if (done) break
    bytes += value.byteLength
    html += decoder.decode(value, { stream: true })
  }
  await reader.cancel().catch(() => {})
  return html
}
