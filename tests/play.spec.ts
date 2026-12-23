import { chromium, test, expect, type Page, type Browser } from '@playwright/test'

const frames = new WeakMap<Page, string[]>()
const names = ['Ada','Bruno','Carla','Dario']
async function enter(browser: Browser, name: string, code?: string) {
  const page = await browser.newPage({ viewport: { width: 375, height: 740 }, hasTouch: true, isMobile: true })
  const errors: string[] = []
  const received: string[] = []
  const external: string[] = []
  page.on('pageerror', err => errors.push(err.message))
  page.on('websocket', socket => {
    expect(socket.url()).toMatch(/\/api\/rooms\/\d{6}\?/)
    if (process.env.GRAVITO_TEST_URL) expect(socket.url()).toMatch(/^wss:/)
    socket.on('framereceived', ({ payload }) => {
      if (typeof payload === 'string' && payload.startsWith('{')) received.push(payload)
    })
  })
  page.on('request', request => {
    if (new URL(request.url()).origin !== new URL(process.env.GRAVITO_TEST_URL || 'http://127.0.0.1:5180/').origin) external.push(request.url())
  })
  page.on('close', () => {
    expect(errors).toEqual([])
    expect(external).toEqual([])
  })
  frames.set(page, received)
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
      if (turn === 0) {
        const guest = pages[1]
        await guest.getByRole('button', { name: 'Classifica', exact: true }).click()
        await expect(guest.locator('#ranking-dialog .person b')).toHaveText(Array(count).fill('0'))
        await guest.getByRole('button', { name: 'Chiudi', exact: true }).click()
      }
      await drag(host)
      await host.getByRole('button', { name: 'Conferma', exact: true }).click()
      await expect(host.getByText('Aspettiamo gli altri')).toBeVisible()
      for (const page of pages.slice(1)) {
        const messages = frames.get(page)!
        expect(messages.length).toBeGreaterThan(0)
        expect(messages.filter(m => JSON.parse(m).state?.phase !== 'results').join('')).not.toContain('"order":')
        await page.getByRole('button', { name: 'Conferma', exact: true }).click()
      }
      const master = pages[turn]
      for (const page of pages) {
        await expect(page.locator('.reveal-card')).toHaveCount(count * 7)
        await expect(page.locator('.card-front').filter({ hasText: /./ })).toHaveCount(0)
        await expect(page.locator('.reveal-action:visible')).toHaveCount(page === master ? 1 : 0)
      }
      const boards = host.locator('.reveal-boards')
      if (count > 2) {
        await boards.evaluate(el => { el.scrollLeft = el.scrollWidth })
        const masterBoard = host.locator('.is-master')
        const viewport = (await boards.boundingBox())!
        expect((await masterBoard.boundingBox())!.x).toBeCloseTo(viewport.x, 0)
        expect(await boards.evaluate(el => el.scrollLeft)).toBeGreaterThan(0)
      }
      const sequence = [1,7,2,6,3,5,4]
      for (const [step, card] of sequence.entries()) {
        await master.getByRole('button', { name: 'Scopri carta ' + card }).click()
        await expect(host.locator('.is-revealed')).toHaveCount((step + 1) * count)
        const word = await master.locator('.is-master .card-front').nth(card - 1).locator('span').first().innerText()
        await expect(host.locator('.card-front').getByText(word, { exact: true })).toHaveCount(count)
        if (step < 6) {
          await expect(master.locator('.reveal-action:visible')).toHaveCount(1)
          await expect(host.locator('#recap-controls')).toBeEmpty()
        }
      }
      for (const page of pages) {
        await expect(page.locator('.is-revealed')).toHaveCount(count * 7)
        await expect(page.locator('.is-master .round-points')).toHaveText((turn === 0 || count===2 ? 12 : 24) + ' punti')
        const players = page.locator('.reveal-board:not(.is-master)')
        for (const [i, name] of names.slice(0, count).entries()) {
          if (i === turn) continue
          const player = players.filter({ has: page.getByText(name, { exact: true }) }).first()
          const deductions = (await player.locator('.difference').allTextContents()).map(Number)
          expect(deductions.reduce((sum, deduction) => sum + deduction, 0)).toBe(turn === 0 || i === 0 ? -12 : 0)
        }
        expect(await page.evaluate(() => document.body.scrollWidth <= innerWidth)).toBe(true)
      }
      await expect(host.locator('main .ranking-list')).toHaveCount(0)
      await host.getByRole('button', { name: 'Riepilogo del turno' }).click()
      for (const page of pages) {
        await expect(page.locator('#summary-title')).toHaveText('Riepilogo del turno')
        if (count === 4) {
          await expect(page.locator('.affinity')).toHaveText(/Nessuna coppia è stata più affine/)
        } else {
          await expect(page.locator('.affinity-names')).toHaveText(count === 2 ? 'Ada e Bruno' : 'Bruno e Carla')
        }
      }
      if (turn+1<count) await host.getByText('Prossimo turno').click()
    }
    if (count === 2) {
      await expect(host.locator('.round-outcome')).toHaveText('Punteggio totale · 24')
      await host.setViewportSize({ width: 320, height: 740 })
      const exit = (await host.locator('#leave').boundingBox())!
      expect(exit.x + exit.width).toBeLessThanOrEqual(320)
    } else {
      await expect(host.locator('.round-outcome')).toHaveText('Parità · ' + names.slice(1, count).join(', '))
      const totals = Array(count - 1).fill(String(12 + 24 * (count - 1))).concat(String(12 * count))
      await expect(host.locator('.round-summary .person b')).toHaveText(totals)
    }
    await host.getByText('Torna alla stanza').click()
    for (const page of pages) await expect(page.locator('#copy')).toBeVisible()
    for (const page of pages) await page.close()
  })
}

test('Codice inesistente', async ({browser}) => {
  const page = await enter(browser,'Eva','999999')
  await expect(page.locator('#notice')).toContainText('Stanza non trovata')
})

test('Rientro automatico, bozze, conferme e risultati dopo ricarica', async ({browser}) => {
  const host = await enter(browser,'Ada')
  const code = await host.locator('#copy b').innerText()
  const guest = await enter(browser,'Bruno',code)
  await host.getByText('Inizia partita').click()
  await expect(guest.locator('#room-code')).toHaveText(code)
  await expect(guest.locator('html')).toHaveCSS('overscroll-behavior-y', 'none')
  const guestCard = guest.locator('#cards button').first()
  await guestCard.press('ArrowDown')
  const guestLabel = await guestCard.getAttribute('aria-label')
  await guest.reload()
  await expect(guest.getByRole('button', { name: guestLabel! })).toBeVisible()
  await guest.getByRole('button', { name: 'Conferma', exact: true }).click()
  await expect(guest.getByText('Aspettiamo gli altri')).toBeVisible()
  await guest.reload()
  await expect(guest.getByText('Aspettiamo gli altri')).toBeVisible()
  await host.emulateMedia({ reducedMotion:'reduce' })
  const card = host.locator('#cards button').first()
  await card.press('ArrowDown')
  await expect(card.locator('span')).toHaveText('2')
  await card.dragTo(host.locator('#cards button').last())
  await expect(card.locator('span')).toHaveText('7')
  const hostLabel = await card.getAttribute('aria-label')
  await host.reload()
  await expect(host.locator('#room-code')).toHaveText(code)
  await expect(host.getByRole('button', { name: hostLabel! })).toBeVisible()
  await expect(guest.getByText('Aspettiamo gli altri')).toBeVisible()
  await host.getByRole('button', { name: 'Conferma', exact: true }).click()
  await host.getByRole('button', { name: 'Scopri carta 1' }).click()
  await expect(guest.locator('.is-revealed')).toHaveCount(2)
  await host.reload()
  await expect(host.locator('.is-revealed')).toHaveCount(2)
  for (const position of [7,2,6,3,5,4]) {
    await host.getByRole('button', { name: 'Scopri carta ' + position }).click()
  }
  await expect(guest.locator('.is-revealed')).toHaveCount(14)
  const scores = ['14 punti','14 punti']
  await expect(host.locator('.round-points')).toHaveText(scores)
  await host.reload()
  await expect(host.locator('.round-points')).toHaveText(scores)
  await expect(guest.locator('.round-points')).toHaveText(scores)
  await host.getByRole('button', { name: 'Riepilogo del turno' }).click()
  await expect(guest.locator('#summary-title')).toBeVisible()
  await guest.reload()
  await expect(guest.locator('.affinity-names')).toHaveText('Ada e Bruno')
  await host.locator('#leave').click()
  await host.locator('#confirm button[value=ok]').click()
  await expect(host.locator('h1')).toHaveText('Gravito')
  await expect(guest.locator('#notice')).toContainText('La stanza è stata chiusa')
  await host.reload()
  await expect(host.locator('h1')).toHaveText('Gravito')
  await guest.close()
  await host.close()
})

test('Il tocco fuori chiude i modali senza confermare l’uscita', async ({ browser }) => {
  const host = await enter(browser,'Ada')
  await expect(host.locator('#room-code')).not.toBeEmpty()
  for (const [button, dialog] of [['#help', '#rules'], ['#leave','#confirm']]) {
    await host.locator(button).tap()
    await expect(host.locator(dialog)).toBeVisible()
    await host.touchscreen.tap(2, 2)
    await expect(host.locator(dialog)).toBeHidden()
    await expect(host.getByRole('heading', { name: 'Stanza' })).toBeVisible()
  }
  await host.close()
})

test('Manifest, cache e riapertura offline', async () => {
  const context = await chromium.launchPersistentContext('', {executablePath: process.env.PWA_CHROMIUM_PATH || process.env.CHROMIUM_PATH})
  const page = context.pages()[0] || await context.newPage()
  await page.goto(process.env.GRAVITO_TEST_URL || 'http://127.0.0.1:5180/')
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

test('Partita con Gravito IA, Master e spiegazioni', async ({ browser }) => {
  const mock = process.env.GRAVITO_TEST_AI_MOCK === '1' && !process.env.GRAVITO_TEST_URL
  const live = process.env.GRAVITO_TEST_LIVE_AI === '1' && !!process.env.GRAVITO_TEST_URL
  test.skip(!mock && !live, 'Requires the isolated mock runtime or explicit live acceptance')
  const rounds = live ? 1 : 2
  const pin = mock ? '01234567' : process.env.GRAVITO_AI_ACCESS_PIN
  if (!pin) throw new Error('Missing local AI access credential')
  const host = await enter(browser, 'Ada IA Test')
  await expect(host.getByText('Inizia allenamento')).toBeEnabled()
  await host.getByRole('button', { name: 'Aggiungi IA' }).click()
  const field = host.getByLabel('Codice di accesso IA')
  await expect(field).toHaveAttribute('inputmode', 'numeric')
  await expect(field).toHaveAttribute('pattern', '[0-9]{8}')
  await field.evaluate((input, value) => { (input as HTMLInputElement).value = value }, pin)
  await host.getByRole('button', { name: 'Aggiungi', exact: true }).click()
  await expect(host.getByText('Gravito IA', { exact: true })).toBeVisible()
  await host.getByLabel('Turni').selectOption(String(rounds))
  await host.getByRole('button', { name: 'Inizia partita' }).click()
  for (let turn = 1; turn <= rounds; turn++) {
    await expect(host.locator('.master-badge')).toHaveText(turn === 1 ? 'Sei il Master' : 'Master · Gravito IA')
    await host.getByRole('button', { name: 'Conferma', exact: true }).click()
    await expect(host.getByRole('button', { name: 'Scopri carta 1' })).toBeVisible({ timeout: 22_000 })
    await expect(host.locator('#ai-explanation')).toBeHidden()
    const before = frames.get(host)!.map(frame => JSON.parse(frame).state)
      .filter(s => s?.turn === turn && s.phase === 'revealing')
    expect(before.every(s => s.revealed.length === 0)).toBe(true)
    for (const [step, position] of [1, 7, 2, 6, 3, 5, 4].entries()) {
      await host.getByRole('button', { name: 'Scopri carta ' + position }).click()
      await expect(host.locator('.is-revealed')).toHaveCount(2 * (step + 1))
      await expect(host.locator('#ai-explanation')).toHaveText(/^Gravito IA · .+: .+/)
      if (turn === 2 && step === 0) {
        const latest = await host.locator('#ai-explanation').innerText()
        await host.reload()
        await expect(host.locator('#ai-explanation')).toHaveText(latest)
        await expect(host.locator('.is-master .board-player b')).toHaveText('Gravito IA')
      }
    }
    await expect(host.locator('.round-points')).toHaveText([/^\d+ punti$/, /^\d+ punti$/])
    await host.getByRole('button', { name: 'Riepilogo del turno' }).click()
    if (turn < rounds) await host.getByRole('button', { name: 'Prossimo turno' }).click()
  }
  await expect(host.locator('.round-outcome')).toHaveText(/^Punteggio totale · \d+$/)
  await host.locator('#leave').click()
  await host.locator('#confirm button[value=ok]').click()
  await expect(host.locator('h1')).toHaveText('Gravito')
  await host.close()
})

test('Allenamento individuale senza IA o classifica', async ({ browser }) => {
  const host = await enter(browser, 'Ada')
  await host.getByLabel('Turni').selectOption('2')
  await host.getByText('Inizia allenamento').click()
  for (let turn = 1; turn <= 2; turn++) {
    await expect(host.locator('#ranking-open')).toBeHidden()
    await host.getByRole('button', { name: 'Conferma', exact: true }).click()
    if (turn === 1) {
      await expect(host.getByText('Turno completato')).toBeVisible()
      await host.reload()
    }
    await host.getByText(turn === 1 ? 'Prossimo turno' : 'Torna alla stanza').click()
  }
  await expect(host.getByText('Inizia allenamento')).toBeEnabled()
  await host.close()
})

test('Dieci giocatori, rientro offline e rotazione del Master', async ({ browser }) => {
  const host = await enter(browser, 'Host')
  const code = await host.locator('#copy b').innerText()
  await host.getByLabel('Turni').selectOption('2')
  const firstGuest = await enter(browser, 'Giocatore 1', code)
  await expect(firstGuest.locator('#copy b')).toHaveText(code)
  const guests = [firstGuest, ...await Promise.all(Array.from({ length: 8 }, (_, i) =>
    enter(browser, 'Giocatore ' + (i + 2), code)))]
  const confirmOrder = (page: Page) => page.getByRole('button', { name: 'Conferma', exact: true })
  async function revealRound(master: Page) {
    for (const position of [1, 7, 2, 6, 3, 5, 4])
      await master.getByRole('button', { name: 'Scopri carta ' + position }).click()
  }
  await expect(host.getByText('Giocatori (10)', { exact: true })).toBeVisible()

  await host.getByText('Inizia partita').click()
  await firstGuest.locator('#cards button').first().press('ArrowDown')
  const draft = await firstGuest.locator('#cards button').first().getAttribute('aria-label')
  await firstGuest.waitForFunction(() => !!navigator.serviceWorker.controller)
  await firstGuest.context().setOffline(true)
  await firstGuest.reload()
  await expect(host.locator('#interrupt')).toContainText('Offline · Giocatore 1')
  await expect(firstGuest.locator('#notice')).toContainText('Sei offline')
  await firstGuest.context().setOffline(false)
  await expect(firstGuest.getByRole('button', { name: draft!, exact: true })).toBeVisible({ timeout: 22000 })
  await expect(host.locator('#interrupt')).toBeEmpty()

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
  await Promise.all(players.map(page => page.close()))
})

test('Suoni, movimento ridotto e riordino su schermo piccolo', async ({ browser }) => {
  const page = await enter(browser, 'Nina')
  await page.setViewportSize({width: 320, height: 640})
  const sound = page.getByRole('button', { name: 'Suoni' })
  await expect(sound).toHaveAttribute('aria-pressed', 'true')
  await sound.click()
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.getByText('Inizia allenamento').click()
  await page.waitForSelector('#cards')
  await page.reload()
  const card = page.locator('#cards button').first()
  await expect(card).toBeVisible()
  await expect(page.locator('#cards .body')).toHaveCount(7)
  const axis = await page.locator('#cards .body').evaluateAll(dots => dots.map(dot => {
    const rect = dot.getBoundingClientRect()
    return { x: rect.x + rect.width / 2, width: rect.width }
  }))
  expect(axis.every(dot => Math.abs(dot.x - axis[0].x) < .5)).toBe(true)
  expect(axis[0].width).toBeGreaterThan(axis[3].width)
  expect(axis[6].width).toBeCloseTo(axis[0].width)
  await expect(sound).toHaveAttribute('aria-pressed', 'false')
  await expect(page.locator('.confirm-order')).toBeInViewport({ratio: 1})
  await card.press('Space')
  await card.press('ArrowDown')
  await expect(card.locator('span')).toHaveText('2')
  await expect(card).toHaveCSS('rotate', 'none')
  expect(await page.evaluate(() => document.getAnimations().length)).toBe(0)
  await card.press('Escape')
  await expect(card.locator('span')).toHaveText('1')
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await card.press('Space')
  await expect(card).toHaveClass(/held/)
  await expect.poll(() => page.locator('.attraction').evaluate((el: HTMLCanvasElement) => el.width)).toBeGreaterThan(0)
  await card.press('ArrowDown')
  await card.press('Space')
  await expect(card.locator('span')).toHaveText('2')
  await expect.poll(() => page.locator('#field').evaluate((el: HTMLCanvasElement) => el.width)).toBe(0)
  await page.close()
})
