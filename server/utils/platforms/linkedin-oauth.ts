const AUTH_URL = 'https://www.linkedin.com/oauth/v2/authorization'
const TOKEN_URL = 'https://www.linkedin.com/oauth/v2/accessToken'
const USERINFO_URL = 'https://api.linkedin.com/v2/userinfo'

export const LINKEDIN_SCOPES = ['openid', 'profile', 'w_member_social']

export interface LinkedInConfig {
  clientId: string
  clientSecret: string
  redirectUri: string
}

export function getLinkedInConfig(): LinkedInConfig {
  const clientId = process.env.LINKEDIN_CLIENT_ID
  const clientSecret = process.env.LINKEDIN_CLIENT_SECRET
  const redirectUri = process.env.LINKEDIN_REDIRECT_URI
  if (!clientId || !clientSecret || !redirectUri) {
    throw new Error(
      'LinkedIn OAuth is not configured. Set LINKEDIN_CLIENT_ID, LINKEDIN_CLIENT_SECRET and LINKEDIN_REDIRECT_URI.',
    )
  }
  return { clientId, clientSecret, redirectUri }
}

export function buildLinkedInAuthUrl(state: string): string {
  const { clientId, redirectUri } = getLinkedInConfig()
  const params = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    redirect_uri: redirectUri,
    state,
    scope: LINKEDIN_SCOPES.join(' '),
  })
  return `${AUTH_URL}?${params.toString()}`
}

export interface LinkedInTokens {
  accessToken: string
  refreshToken?: string
  expiresIn: number
}

interface TokenResponse {
  access_token?: string
  refresh_token?: string
  expires_in?: number
}

async function tokenRequest(body: URLSearchParams): Promise<LinkedInTokens> {
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  })
  const data = (await res.json().catch(() => ({}))) as TokenResponse
  if (!res.ok || !data.access_token) {
    throw new Error(
      `LinkedIn token request failed (${res.status}): ${JSON.stringify(data)}`,
    )
  }
  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    expiresIn: data.expires_in ?? 0,
  }
}

/** Exchange the one-time authorization code for access + refresh tokens. */
export function exchangeCodeForTokens(code: string): Promise<LinkedInTokens> {
  const { clientId, clientSecret, redirectUri } = getLinkedInConfig()
  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    code,
    client_id: clientId,
    client_secret: clientSecret,
    redirect_uri: redirectUri,
  })
  return tokenRequest(body)
}

/** Refresh an expired access token using the stored refresh token. */
export function refreshLinkedInToken(
  refreshToken: string,
): Promise<LinkedInTokens> {
  const { clientId, clientSecret } = getLinkedInConfig()
  const body = new URLSearchParams({
    grant_type: 'refresh_token',
    refresh_token: refreshToken,
    client_id: clientId,
    client_secret: clientSecret,
  })
  return tokenRequest(body)
}

export interface LinkedInUserInfo {
  /** OpenID subject — the member's plain ID, used to build `urn:li:person:{id}`. */
  sub: string
  name?: string
}

export async function fetchLinkedInUserInfo(
  accessToken: string,
): Promise<LinkedInUserInfo> {
  const res = await fetch(USERINFO_URL, {
    headers: { Authorization: `Bearer ${accessToken}` },
  })
  const data = (await res.json().catch(() => ({}))) as LinkedInUserInfo
  if (!res.ok || !data.sub) {
    throw new Error(
      `LinkedIn userinfo request failed (${res.status}): ${JSON.stringify(data)}`,
    )
  }
  return data
}
