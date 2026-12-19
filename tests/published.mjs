// Run with desktop Chrome and an ephemeral profile. Only our temporary room is used.
import { chromium, expect } from '@playwright/test'

const url = 'https://diegodsdts.github.io/gravito/'
const context = await chromium.launchPersistentContext('', {
  channel: 'chrome',
  headless: false,
  timeout: 30000
})
try {
  const page = context.pages()[0]
  const response = await page.goto(url)
  expect(response.status()).toBe(200)
  await expect(page.locator('h1')).toHaveText('Gravito')
  await page.waitForFunction(() => !!navigator.serviceWorker.controller)
  console.log('GitHub Pages e service worker disponibili')
  const session = await context.newCDPSession(page)
  const manifest = await session.send('Page.getAppManifest')
  expect(manifest.manifest.id).toBe(url)
  expect((await session.send('Page.getInstallabilityErrors')).installabilityErrors).toEqual([])
  await session.send('PWA.install', {manifestId:url})
  console.log('Gravito installato')
  const browserSession = await context.browser().newBrowserCDPSession()
  await browserSession.send('PWA.launch', {manifestId:url})
  await expect.poll(async () => {
    for (const tab of context.pages()) {
      if (tab.url() === url && await tab.evaluate(() =>
        matchMedia('(display-mode: standalone)').matches && document.querySelector('h1')?.textContent === 'Gravito'))
        return true
    }
    return false
  }, { timeout: 15000 }).toBe(true)
  console.log('Avvio standalone verificato')

  const host = await context.newPage()
  const guest = await context.browser().newPage()
  await Promise.all([host.goto(url),guest.goto(url)])
  await host.fill('#name','Ada')
  await host.click('main .primary')
  const code = await host.locator('#copy b').innerText({timeout:18000})
  await guest.fill('#name','Bruno')
  await guest.click('#join')
  await guest.fill('#code',code)
  await guest.click('main .primary')
  await expect(guest.locator('#copy b')).toHaveText(code,{timeout:18000})
  await host.selectOption('select','1')
  await host.getByText('Inizia partita').click()
  await guest.locator('#cards button').first().press('ArrowDown')
  await guest.getByText('Conferma ordine').click()
  await host.getByText('Conferma ordine').click()
  for (const client of [guest,host]) {
    await expect(client.locator('main h2')).toHaveText('Distanza totale · 2')
  }
  console.log('Partita sul sito pubblico completata con PeerJS Cloud')
  await guest.close()
  await host.close()
  await browserSession.send('PWA.uninstall', {manifestId:url})
} finally {
  await context.close()
}
