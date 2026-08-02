import { z } from 'zod'

import { db } from '../../../db/client'
import { platformConnections } from '../../../db/schema'
import { encrypt } from '../../../utils/crypto'
import {
  exchangeCodeForTokens,
  fetchLinkedInUserInfo,
} from '../../../utils/platforms/linkedin-oauth'

const querySchema = z.object({
  code: z.string().min(1),
  state: z.string().min(1),
})

export default defineEventHandler(async (event) => {
  const parsed = querySchema.safeParse(getQuery(event))
  if (!parsed.success) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Missing code or state query parameters',
    })
  }

  const storedState = getCookie(event, 'linkedin_oauth_state')
  deleteCookie(event, 'linkedin_oauth_state')
  if (!storedState || storedState !== parsed.data.state) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Invalid OAuth state (CSRF check failed)',
    })
  }

  const tokens = await exchangeCodeForTokens(parsed.data.code)
  const userInfo = await fetchLinkedInUserInfo(tokens.accessToken)

  const [connection] = await db
    .insert(platformConnections)
    .values({
      platform: 'linkedin',
      displayName: userInfo.name ?? userInfo.sub,
      credentials: encrypt({
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken,
        expiresAt: Date.now() + tokens.expiresIn * 1000,
        personId: userInfo.sub,
      }),
    })
    .returning()

  return {
    id: connection.id,
    platform: connection.platform,
    displayName: connection.displayName,
    createdAt: connection.createdAt,
  }
})
