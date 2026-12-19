import { defineConfig } from '@playwright/test'

export default defineConfig({
  testMatch: '**/*.spec.ts',
  workers: 1,
  timeout: 60000,
  use: {
    baseURL: 'http://127.0.0.1:5180/gravito/',
    launchOptions: { executablePath: process.env.CHROMIUM_PATH }
  },
  webServer: [
    { command: 'peerjs --expire_timeout 1200 --host 127.0.0.1 --port 9100', port: 9100 },
    { command: 'vite --port 5180 --bypass-lock --strictPort --host 127.0.0.1', port: 5180, env: { VITE_SIGNAL_PORT: '9100' } },
    { command: 'vite preview --port 4180 --bypass-lock --strictPort --host 127.0.0.1', port: 4180 }
  ]
})
