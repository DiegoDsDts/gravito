// Desktop Chrome, ephemeral profiles and a temporary room on the published site.
import { chromium, expect } from '@playwright/test'

const url = 'https://diegodsdts.github.io/gravito/'
const notice = text => console.log('::notice::' + text)
async function check(name, run) {
  let context
  try {
    context = await chromium.launchPersistentContext('', { channel: 'chrome', headless: false })
    context.setDefaultTimeout(20000)
    const page = context.pages()[0]
    const response = await page.goto(url, {waitUntil:'domcontentloaded'})
    expect(response.status()).toBe(200)
    await expect(page.locator('h1')).toHaveText('Gravito')
    notice(name + ' · Pagina disponibile')
    await run(context, page)
    notice(name + ' · Verifica riuscita')
  } catch (error) {
    const message = error.message.replaceAll('\n', ' ').slice(0, 500)
    console.error('::error::' + name + ' · ' + message)
    process.exitCode = 1
  } finally {
    await context?.close()
  }
}

await check('PWA', async (context, page) => {
  await page.waitForFunction(() => !!navigator.serviceWorker.controller)
  const session = await context.newCDPSession(page)
  const manifest = await session.send('Page.getAppManifest')
  expect(manifest.manifest.id).toBe(url)
  expect((await session.send('Page.getInstallabilityErrors')).installabilityErrors).toEqual([])
  notice('Manifest e service worker disponibili')
  await session.send('PWA.install', {manifestId:url})
  notice('Gravito installato')
  const browserSession = await context.browser().newBrowserCDPSession()
  await browserSession.send('PWA.launch', {manifestId:url})
  await expect.poll(async () => {
    for (const tab of context.pages()) {
      if (tab.url() === url && await tab.evaluate(() =>
        matchMedia('(display-mode: standalone)').matches && document.querySelector('h1')?.textContent === 'Gravito'))
        return true
    }
    return false
  }, {timeout:15000}).toBe(true)
  notice('Avvio standalone verificato')
  await browserSession.send('PWA.uninstall', {manifestId:url})
})

await check('PeerJS Cloud', async (context, host) => {
  const guest = await context.browser().newPage()
  await guest.goto(url)
  await host.fill('#name','Ada')
  await host.click('main .primary')
  const code = await host.locator('#copy b').innerText()
  notice('Stanza creata')
  await guest.fill('#name','Bruno')
  await guest.click('#join')
  await guest.fill('#code',code)
  await guest.click('main .primary')
  await expect(guest.locator('#copy b')).toHaveText(code,{timeout:18000})
  notice('Ospite connesso')
  await host.selectOption('select','1')
  await host.getByText('Inizia partita').click()
  await guest.locator('#cards button').first().press('ArrowDown')
  await guest.getByText('Conferma ordine').click()
  await host.getByText('Conferma ordine').click()
  for (const client of [guest,host]) {
    await expect(client.locator('main h2')).toHaveText('Distanza totale · 2')
  }
  await guest.close()
})
