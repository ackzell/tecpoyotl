/**
 * Repo media paths become `raw.githubusercontent.com` URLs (the repo is
 * public); https URLs pass through.
 */
export function mediaUrlResolver(repo: string | undefined, branch: string) {
  return (src: string): string => {
    if (src.startsWith('https://')) return src
    if (!repo) {
      throw new Error('No repo for media URLs: set "repo" in tecpoyotl.config.json')
    }
    const path = src.split('/').map(encodeURIComponent).join('/')
    return `https://raw.githubusercontent.com/${repo}/${encodeURIComponent(branch)}/${path}`
  }
}
