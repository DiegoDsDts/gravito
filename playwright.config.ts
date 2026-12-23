import { defineConfig } from '@playwright/test'

const publicURL = process.env.GRAVITO_TEST_URL
if (publicURL && !/^https:\/\/gravito\.[a-z0-9-]+\.workers\.dev\/?$/.test(publicURL))
  throw new Error('Expected the HTTPS origin of the gravito Worker.')
const localConfig = process.env.GRAVITO_TEST_AI_MOCK === '1' ? 'tests/wrangler.mock.jsonc' : 'wrangler.jsonc'

export default defineConfig({
  testMatch: '**/*.spec.ts',
  workers: 1,
  timeout: 60000,
  use: {
    baseURL: publicURL || 'http://127.0.0.1:5180/',
    launchOptions: { executablePath: process.env.CHROMIUM_PATH }
  },
  webServer: publicURL ? undefined : {
    command: `npm run build && npx wrangler dev --config ${localConfig} --ip 127.0.0.1 --port 5180 --persist-to .wrangler/e2e-ai`,
    port: 5180,
    timeout: 60000,
  },
})
