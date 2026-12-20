// Desktop Chrome, ephemeral profiles and a temporary room on the published site.
import { chromium, expect } from '@playwright/test'

const url = 'https://diegodsdts.github.io/gravito/'
const notice = text => console.log('::notice::' + text)
async function check(name, run, required = true) {
  let context
  try {
    context = await chromium.launchPersistentContext('', { channel: 'chrome', headless: false, viewport: null })
    context.setDefaultTimeout(20000)
    const page = context.pages()[0]
    const response = await page.goto(url, {waitUntil:'domcontentloaded'})
    expect(response.status()).toBe(200)
    await expect(page.locator('h1')).toHaveText('Gravito')
    console.log(name + ' · Pagina disponibile')
    await run(context, page)
    notice(name + ' · Verifica riuscita')
  } catch (error) {
    const message = error.message.replaceAll('\n', ' ').slice(0, 500)
    console.error((required ? '::error::' : '::warning::') + name + ' · ' + message)
    if (required) process.exitCode = 1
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
  console.log('Manifest e service worker disponibili')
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
  console.log('Stanza creata')
  await guest.fill('#name','Ada')
  await guest.click('#join')
  await guest.fill('#code',code.match(/../g).join(' '))
  await expect(guest.locator('#code')).toHaveValue(code)
  await guest.click('main .primary')
  await expect(guest.locator('#copy b')).toHaveText(code,{timeout:18000})
  console.log('Ospite connesso')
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
  for (const [name, order, other] of [['Ada', adaOrder, brunoOrder], ['Bruno', brunoOrder, adaOrder]]) {
    const cards = comparison.getByRole('region', { name }).locator('li')
    for (const [i, word] of order.entries()) {
      const expected = i === other.indexOf(word) ? 'rgb(155, 208, 167)' : 'rgb(191, 214, 141)'
      await expect(cards.nth(i)).toHaveCSS('background-color', expected)
    }
  }
  await comparison.getByRole('button', { name: 'Chiudi' }).click()
  await expect(comparison).toBeHidden()
  await guest.close()
})

async function createRoom(host, rounds) {
  await host.fill('#name', 'Host')
  await host.click('main .primary')
  const code = await host.locator('#copy b').innerText()
  await host.selectOption('select', String(rounds))
  return code
}

async function joinRoom(page, name, code) {
  await page.goto(url)
  await page.fill('#name', name)
  await page.click('#join')
  await page.fill('#code', code)
  await page.click('main .primary')
  await expect(page.locator('#copy b')).toHaveText(code, { timeout: 22000 })
}

const confirmOrder = page => page.getByRole('button', { name: 'Conferma', exact: true })
async function revealRound(master) {
  for (const position of [1, 7, 2, 6, 3, 5, 4]) {
    await master.getByRole('button', { name: 'Scopri carta ' + position }).click()
  }
}

await check('Partita con 10 giocatori', async (context, host) => {
  const code = await createRoom(host, 2)
  const guests = []
  for (let i = 0; i < 9; i++) guests.push(await context.browser().newPage())
  const firstGuest = guests[0]
  await firstGuest.addInitScript(() => {
    const createChannel = RTCPeerConnection.prototype.createDataChannel
    RTCPeerConnection.prototype.createDataChannel = function (...args) {
      return (window.testChannel = createChannel.apply(this, args))
    }
  })
  await joinRoom(firstGuest, 'Giocatore 1', code)
  await Promise.all(guests.slice(1).map((page, i) => joinRoom(page, 'Giocatore ' + (i + 2), code)))
  await expect(host.getByText('Giocatori (10)', { exact: true })).toBeVisible()
  notice('Dieci giocatori connessi alla stessa stanza')

  await host.getByText('Inizia partita').click()
  await firstGuest.locator('#cards button').first().press('ArrowDown')
  const draft = await firstGuest.locator('#cards button').first().getAttribute('aria-label')
  await firstGuest.waitForFunction(() => !!navigator.serviceWorker.controller)
  await firstGuest.context().setOffline(true)
  await firstGuest.evaluate(() => window.testChannel.close())
  await expect(host.locator('#interrupt')).toContainText('Offline · Giocatore 1')
  await firstGuest.reload()
  await expect(firstGuest.locator('#notice')).toContainText('Sei offline')
  await firstGuest.context().setOffline(false)
  await expect(firstGuest.getByRole('button', { name: draft, exact: true })).toBeVisible({ timeout: 22000 })
  await expect(host.locator('#interrupt')).toBeEmpty()
  notice('Ospite rientrato dopo una perdita di rete con la bozza conservata')

  const players = [host, ...guests]
  await Promise.all(players.map(page => confirmOrder(page).click()))
  await revealRound(host)
  for (const page of players) await expect(page.locator('.reveal-card.is-revealed')).toHaveCount(70)
  await host.getByRole('button', { name: 'Riepilogo del turno' }).click()
  await host.getByRole('button', { name: 'Prossimo turno' }).click()

  await expect(firstGuest.locator('main .master-badge')).toHaveText('Sei il Master')
  await Promise.all(guests.map(page => confirmOrder(page).click()))
  await expect(firstGuest.getByText('Aspettiamo gli altri')).toBeVisible()
  await host.reload()
  await expect(host.locator('#room-code')).toHaveText(code)
  await expect(confirmOrder(host)).toBeVisible({ timeout: 22000 })
  await expect(firstGuest.getByText('Aspettiamo gli altri')).toBeVisible()
  await expect(host.locator('#interrupt')).toBeEmpty({ timeout: 22000 })
  await confirmOrder(host).click()
  await revealRound(firstGuest)
  await host.getByRole('button', { name: 'Riepilogo del turno' }).click()
  for (const page of players) {
    await expect(page.locator('main .ranking-list .person')).toHaveCount(10)
    await expect(page.getByText('Classifica finale', { exact: true })).toBeVisible()
  }
  notice('Due turni conclusi da tutti, con ricarica dell’host e Master ruotato')
  await Promise.all(guests.map(page => page.close()))
})

await check('Connessione tramite relay TURN', async (context, host) => {
  const code = await createRoom(host, 1)
  const results = await Promise.all(['udp', 'tcp'].map(async transport => {
    const guest = await context.browser().newPage()
    try {
      await guest.addInitScript(protocol => {
        const NativePeerConnection = RTCPeerConnection
        window.relayErrors = []
        window.RTCPeerConnection = class extends NativePeerConnection {
          constructor(config) {
            const iceServers = config?.iceServers?.flatMap(server => {
              const urls = [server.urls].flat().filter(url => url.startsWith('turn:'))
              return urls.length ? [{
                ...server,
                urls: urls.map(url => url.split('?')[0] + '?transport=' + protocol)
              }] : []
            })
            super({ ...config, iceServers, iceTransportPolicy: 'relay' })
            this.addEventListener('icecandidateerror', event => {
              window.relayErrors.push(event.url + ' · ' + event.errorCode + ' ' + event.errorText)
            })
          }
        }
      }, transport)
      await joinRoom(guest, 'Ospite relay ' + transport, code)
      notice('Ospite connesso via TURN ' + transport.toUpperCase())
      return { transport, success: true }
    } catch {
      const errors = await guest.evaluate(() => [...new Set(window.relayErrors)])
      return { transport, success: false, errors }
    } finally {
      await guest.close()
    }
  }))
  const failures = results.filter(result => !result.success).map(({transport, errors}) =>
    transport.toUpperCase() + ' · ' + (errors.join(', ') || 'nessun collegamento ricevuto'))
  if (failures.length === results.length) throw Error(failures.join(' / '))
  if (failures.length) console.log('Relay non disponibile per ' + failures.join(' / '))
}, false)
