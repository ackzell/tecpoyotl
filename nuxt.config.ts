// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
  compatibilityDate: '2026-12-01',
  modules: ['@nuxt/ui', 'nuxt-auth-utils'],
  // A single-page app: the Worker's free plan (10 ms CPU) leaves no room for SSR.
  ssr: false,
  css: ['~/assets/css/main.css'],
  // Ships the icons our pages name; the Worker would fetch them from a CDN.
  icon: { clientBundle: { scan: true } },
  app: { head: { title: 'tecpoyotl', htmlAttrs: { lang: 'en' } } },
  runtimeConfig: {
    // Secrets come from NUXT_APP_SECRET and NUXT_OAUTH_GITHUB_*, never from here.
    session: { maxAge: 60 * 60 * 24 * 7 },
    // NUXT_WAKE_SECRET when deployed: the clock Worker's WAKE_SECRET.
    wakeSecret: '',
  },
  $development: {
    runtimeConfig: {
      // Safari drops `Secure` cookies on http://localhost.
      session: { cookie: { secure: false } },
      // The publisher's variable in .env. Only here: a build would bake it in.
      wakeSecret: process.env.WAKE_SECRET ?? '',
    },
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
        // Lets it fetch the clock, a Worker on the same workers.dev subdomain
        // (error 1042 without it).
        compatibility_flags: ['global_fetch_strictly_public'],
        observability: { enabled: true },
      },
    },
  },
})
