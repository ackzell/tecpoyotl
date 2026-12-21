declare module '#auth-utils' {
  interface User {
    /** GitHub username. */
    login: string
  }
  /** Stays on the server: sealed in the session cookie, never sent to the page. */
  interface SecureSessionData {
    github?: {
      accessToken: string
      refreshToken?: string
      /** Epoch ms; unset if the token doesn't expire. */
      expiresAt?: number
    }
  }
}

export {}
