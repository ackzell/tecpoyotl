import { describe, expect, it } from 'vite-plus/test'

import { parseLinkPreview } from './opengraph'

const page = 'https://example-podcast.fm/episodios/42'

describe('parseLinkPreview', () => {
  it('reads Open Graph tags, in any attribute order, decoding entities', () => {
    const html = `<html><head>
      <title>Fallback</title>
      <meta property="og:title" content="Episodio 42: &quot;Caf&eacute;&quot; &amp; c&#243;digo">
      <meta content='&Ntilde;and&uacute; &iquest;s&iacute;?' property='og:description' />
      <meta property="og:image" content="/covers/42.jpg">
    </head></html>`
    expect(parseLinkPreview(html, page)).toEqual({
      title: 'Episodio 42: "Café" & código',
      description: 'Ñandú ¿sí?',
      image: 'https://example-podcast.fm/covers/42.jpg',
    })
  })

  it('falls back to Twitter tags, the meta description and <title>', () => {
    const html = `<title>Ep 42 &amp; more</title>
      <meta name="description" content="Plain description">
      <meta name="twitter:image" content="https://cdn.example/42.png">`
    expect(parseLinkPreview(html, page)).toEqual({
      title: 'Ep 42 & more',
      description: 'Plain description',
      image: 'https://cdn.example/42.png',
    })
  })

  it('prefers the first value of a repeated tag', () => {
    const html = `<meta property="og:image" content="https://a.example/1.jpg">
      <meta property="og:image" content="https://a.example/2.jpg">`
    expect(parseLinkPreview(html, page).image).toBe('https://a.example/1.jpg')
  })

  it('ignores image URLs that are not http(s)', () => {
    const html = `<meta property="og:image" content="javascript:alert(1)">`
    expect(parseLinkPreview(html, page).image).toBeUndefined()
  })

  it('returns empty strings for a page with no metadata', () => {
    expect(parseLinkPreview('<p>hi</p>', page)).toEqual({
      title: '',
      description: '',
      image: undefined,
    })
  })
})
