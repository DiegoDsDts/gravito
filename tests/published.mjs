// Desktop Chrome, ephemeral profiles and a temporary room on the published site.
import { chromium, expect } from '@playwright/test'

const url = 'https://diegodsdts.github.io/gravito/'
const notice = text => console.log('::notice::' + text)
async function check(name, run) {
  let context
  try {
    context = await chromium.launchPersistentContext('', { channel: 'chrome', headless: false, viewport: null })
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
  // Ask Chrome to open the installed app in its own window, then check
  // the actual display mode reported by the running document.
  await browserSession.send('PWA.changeAppUserSettings', {manifestId:url, displayMode:'standalone'})
  await session.send('PWA.openCurrentPageInApp', {manifestId:url})
  await expect.poll(async () => {
    return Promise.all(context.pages().map(tab => tab.evaluate(() => ({
      path: location.pathname,
      standalone: matchMedia('(display-mode: standalone)').matches,
      title: document.querySelector('h1')?.textContent
    }))))
  }, {timeout:15000}).toContainEqual({path:'/gravito/', standalone:true, title:'Gravito'})
  notice('Avvio standalone verificato')
  await browserSession.send('PWA.uninstall', {manifestId:url})
})

await check('PeerJS Cloud', async (context, host) => {
  const guest = await context.browser().newPage()
  await guest.goto(url)
  await host.fill('#name','Bruno')
  await host.click('main .primary')
  const code = await host.locator('#copy b').innerText()
  expect(code).toMatch(/^\d{6}$/)
  notice('Stanza creata')
  await guest.fill('#name','Ada')
  await guest.click('#join')
  await guest.fill('#code',code.match(/../g).join(' '))
  await expect(guest.locator('#code')).toHaveValue(code)
  await guest.click('main .primary')
  await expect(guest.locator('#copy b')).toHaveText(code,{timeout:18000})
  notice('Ospite connesso')
  await host.selectOption('select','1')
  await host.getByText('Inizia partita').click()
  await guest.locator('#cards button').first().press('ArrowDown')
  await guest.getByRole('button', { name: 'Conferma', exact: true }).click()
  await expect(guest.getByText('Aspettiamo gli altri')).toBeVisible()
  await guest.reload()
  await expect(guest.getByText('Aspettiamo gli altri')).toBeVisible()
  await host.reload()
  await expect(host.locator('#room-code')).toHaveText(code)
  await host.getByRole('button', { name: 'Conferma', exact: true }).click()
  await expect(guest.locator('.reveal-card')).toHaveCount(14)
  await expect(guest.locator('.card-front').filter({ hasText: /./ })).toHaveCount(0)
  for (const position of [1,7,2,6,3,5,4]) {
    await host.getByRole('button', { name: 'Scopri carta ' + position }).click()
  }
  await expect(guest.locator('.round-points')).toHaveText(['22 punti','22 punti'])
  await guest.getByRole('button', { name: 'Classifica', exact: true }).click()
  await expect(guest.locator('#ranking-dialog .person b')).toHaveText(['22','22'])
  await expect(guest.locator('#ranking-dialog .person span')).toHaveText(['Ada','Bruno'])
  await guest.getByRole('button', { name: 'Chiudi', exact: true }).click()
  const orderedWords = async name => guest.getByRole('region', { name, exact: true })
    .locator('.card-front > span:first-child').allTextContents()
  const adaOrder = await orderedWords('Ada')
  const brunoOrder = await orderedWords('Bruno')
  await host.getByRole('button', { name: 'Riepilogo del turno' }).click()
  for (const client of [guest,host]) {
    await expect(client.locator('.round-outcome')).toHaveText('Punteggio totale · 22')
    await expect(client.locator('.affinity-names')).toHaveText('Ada e Bruno')
  }
  await guest.locator('#pair-open').click()
  const comparison = guest.getByRole('dialog', { name: 'Confronto della coppia' })
  await expect(comparison.locator('h3')).toHaveText(['Ada','Bruno'])
  await expect(comparison.getByRole('region', { name: 'Ada' }).locator('li')).toHaveText(adaOrder)
  await expect(comparison.getByRole('region', { name: 'Bruno' }).locator('li')).toHaveText(brunoOrder)
  await expect(comparison).not.toContainText('punti')
  await comparison.getByRole('button', { name: 'Chiudi' }).click()
  await expect(comparison).toBeHidden()
  await guest.close()
})
