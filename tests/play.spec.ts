import { chromium, test, expect, type Page, type Browser } from '@playwright/test'

const names = ['Ada','Bruno','Carla','Dario']
async function enter(browser: Browser, name: string, code?: string) {
  const page = await browser.newPage({ viewport: { width: 375, height: 740 }, hasTouch: true, isMobile: true })
  page.on('pageerror', err => console.error(err))
  await page.addInitScript(() => {
    const received: string[] = []
    Object.assign(window, { received })
    const dispatch = RTCDataChannel.prototype.addEventListener
    RTCDataChannel.prototype.addEventListener = function(type: string, ...args: any[]) {
      if (type === 'message') dispatch.call(this, 'message', (e: Event) => received.push(new TextDecoder().decode((e as MessageEvent).data)))
      return Reflect.apply(dispatch, this, [type,...args])
    }
  })
  await page.goto('./')
  await page.locator('#name').fill(name)
  if (code) {
    await page.locator('#join').click()
    await page.locator('#code').fill(code)
  }
  await page.locator('main .primary').click()
  return page
}

async function drag(page: Page) {
  const first = page.locator('#cards button').first()
  const last = page.locator('#cards button').last()
  const a = (await first.boundingBox())!
  const b = (await last.boundingBox())!
  const session = await page.context().newCDPSession(page)
  const point = (y: number) => [{ x: 125, y: y+15 }]
  await session.send('Input.dispatchTouchEvent', { type:'touchStart', touchPoints:point(a.y) })
  for (let i=1;i<=12;i++) {
    await session.send('Input.dispatchTouchEvent', { type:'touchMove', touchPoints:point(a.y + (b.y-a.y)*i/12) })
  }
  await session.send('Input.dispatchTouchEvent', { type:'touchEnd', touchPoints:[] })
  await expect(first.locator('span')).toHaveText('7')
  await expect.poll(async () => Math.abs((await first.boundingBox())!.y - b.y)).toBeLessThan(1)
  expect(await page.evaluate(() => window.scrollY)).toBe(0)
}

for (const count of [2,3,4]) {
  test('Partita completa con ' + count + ' giocatori', async ({ browser }) => {
    const host = await enter(browser, names[0])
    const code = await host.locator('#copy b').innerText()
    const pages = [host]
    for (const name of names.slice(1,count)) {
      const guest = await enter(browser,name,code)
      await expect(guest.locator('#copy b')).toHaveText(code)
      pages.push(guest)
    }
    await host.locator('select').selectOption(String(count))
    await host.getByText('Inizia partita').click()
    for (let turn=0;turn<count;turn++) {
      for (const [i,page] of pages.entries()) {
        await expect(page.locator('#cards button')).toHaveCount(7)
        await expect(page.locator('.board .row')).toContainText(turn===i ? 'Sei il Master' : 'Master · '+names[turn])
        expect(await page.locator('#cards button').allTextContents()).toEqual(await host.locator('#cards button').allTextContents())
        expect(await page.evaluate(() => document.body.scrollWidth <= innerWidth)).toBe(true)
      }
      await drag(host)
      await host.getByText('Conferma ordine').click()
      await expect(host.getByText('Ordine confermato')).toBeVisible()
      for (const page of pages.slice(1)) {
        const messages = await page.evaluate(() => (window as any).received as string[])
        expect(messages.length).toBeGreaterThan(0)
        expect(messages.filter(m => JSON.parse(m).state?.phase !== 'results').join('')).not.toContain('"order":')
        await page.getByText('Conferma ordine').click()
      }
      for (const page of pages) {
        await expect(page.locator('.column')).toHaveCount(count)
        const scores = await page.locator('.column small').allTextContents()
        expect(scores[0]).toBe('Master · Distanza ' + (turn === 0 || count===2 ? 12 : 0))
        expect(await page.locator('.cell').allTextContents()).toEqual(await host.locator('.cell').allTextContents())
      }
      if (turn+1<count) await host.getByText('Prossimo turno').click()
    }
    await host.getByText('Torna alla stanza').click()
    for (const page of pages) await expect(page.locator('#copy')).toBeVisible()
    for (const page of pages) await page.close()
  })
}

test('Codice inesistente', async ({browser}) => {
  const page = await enter(browser,'Eva','ZZZZZ')
  await expect(page.locator('#notice')).toContainText('Stanza non trovata')
})

test('Rientro dopo ricarica, mouse e tastiera', async ({browser}) => {
  const host = await enter(browser,'Ada')
  const code = await host.locator('#copy b').innerText()
  const guest = await enter(browser,'Bruno',code)
  await host.getByText('Inizia partita').click()
  await guest.getByText('Conferma ordine').click()
  await expect(guest.getByText('Ordine confermato')).toBeVisible()
  await guest.reload()
  await guest.locator('#join').click()
  await guest.locator('#code').fill(code)
  await guest.locator('main .primary').click()
  await expect(guest.getByText('Ordine confermato')).toBeVisible()
  await host.emulateMedia({ reducedMotion:'reduce' })
  const card = host.locator('#cards button').first()
  await card.press('ArrowDown')
  await expect(card.locator('span')).toHaveText('2')
  await card.dragTo(host.locator('#cards button').last())
  await expect(card.locator('span')).toHaveText('7')
  await host.getByText('Conferma ordine').click()
  await expect(guest.locator('.column')).toHaveCount(2)
})

test('Manifest, cache e riapertura offline', async () => {
  const context = await chromium.launchPersistentContext('', {executablePath: process.env.PWA_CHROMIUM_PATH || process.env.CHROMIUM_PATH})
  const page = context.pages()[0] || await context.newPage()
  await page.goto('http://127.0.0.1:4180/gravito/')
  await page.evaluate(async () => { await navigator.serviceWorker.ready })
  await page.waitForFunction(() => !!navigator.serviceWorker.controller)
  const session = await context.newCDPSession(page)
  const manifest = await session.send('Page.getAppManifest')
  expect(manifest.errors).toEqual([])
  expect((await session.send('Page.getInstallabilityErrors')).installabilityErrors).toEqual([])
  await session.detach()
  await context.setOffline(true)
  await page.waitForFunction(() => !navigator.onLine)
  const response = await page.reload()
  expect(response?.fromServiceWorker()).toBe(true)
  await expect(page.locator('h1')).toHaveText('Gravito')
  await expect(page.locator('#notice')).toContainText('offline')
  await context.close()
})
