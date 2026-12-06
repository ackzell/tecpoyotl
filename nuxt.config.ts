// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
  compatibilityDate: '2026-12-01',
  modules: ['@unocss/nuxt', 'nuxt-auth-utils'],
  // A single-page app: the Worker's free plan (10 ms CPU) leaves no room for SSR.
  ssr: false,
  css: ['@unocss/reset/tailwind.css'],
  app: { head: { title: 'tecpoyotl', htmlAttrs: { lang: 'en' } } },
  runtimeConfig: {
    // Secrets come from NUXT_APP_SECRET and NUXT_OAUTH_GITHUB_*, never from here.
    session: { maxAge: 60 * 60 * 24 * 7 },
  },
  $development: {
    // Safari drops `Secure` cookies on http://localhost.
    runtimeConfig: { session: { cookie: { secure: false } } },
  },
  // The UI's own Worker, next to the clock's (worker/wrangler.jsonc).
  nitro: {
    preset: 'cloudflare_module',
    cloudflare: {
      deployConfig: true,
      nodeCompat: true,
      wrangler: {
        name: 'tecpoyotl-ui',
        // The podcast's account, "(( MtR ))". Not a secret.
        account_id: '06f595c67bcb6c0ec632fe44a5db49c2',
        workers_dev: true,
        observability: { enabled: true },
      },
    },
  },
})
