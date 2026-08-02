import { randomBytes } from 'node:crypto'

import { buildLinkedInAuthUrl } from '../../../utils/platforms/linkedin-oauth'

export default defineEventHandler(async (event) => {
  const state = randomBytes(16).toString('hex')
  setCookie(event, 'linkedin_oauth_state', state, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: 600,
  })

  const authUrl = buildLinkedInAuthUrl(state)
  await sendRedirect(event, authUrl)
})
