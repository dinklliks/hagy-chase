import { defineConfig } from 'vitest/config'

export default defineConfig({
  // BASE_PATH sets where the site is served: the GitHub Pages preview path
  // (/hagy-chase/) for now, the custom domain root (/) at takeover.
  base: process.env.BASE_PATH || '/',
  test: {
    include: ['tests/**/*.test.ts'],
    passWithNoTests: true,
  },
})
