// Vite+ config: test (Vitest), lint (Oxlint) and fmt (Oxfmt).
// Nuxt keeps its own config in nuxt.config.ts; it runs on the Vite+ core
// through the `vite` override in pnpm-workspace.yaml.
import { defineConfig } from 'vite-plus'

const ignored = [
  '.nuxt/**',
  '.output/**',
  '.data/**',
  '.wrangler/**',
  'node_modules/**',
  'pnpm-lock.yaml',
]

export default defineConfig({
  test: {
    include: ['publisher/**/*.test.ts', 'shared/**/*.test.ts', 'worker/**/*.test.ts'],
  },
  lint: {
    ignorePatterns: ignored,
    options: {
      typeAware: true,
      typeCheck: true,
    },
  },
  fmt: {
    ignorePatterns: ignored,
    semi: false,
    singleQuote: true,
  },
})
