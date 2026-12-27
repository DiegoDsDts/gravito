import { chromium, test, expect, type Page, type Browser } from '@playwright/test'

const frames = new WeakMap<Page, string[]>()
const names = ['Ada','Bruno','Carla','Dario']
// Finish only the round intro, including after reloads and offline navigation.
async function skipRoundIntro(page: Page) {
  await page.addInitScript(() => {
    new MutationObserver(changes => {
      for (const { target } of changes) {
        if (target instanceof HTMLElement && target.matches('.board[inert]')) {
          for (const animation of target.getAnimations({ subtree: true })) {
            if (animation.effect instanceof KeyframeEffect && (animation.effect.getTiming().delay ?? 0) >= 4000)
              animation.finish()
          }
        }
      }
    }).observe(document, { subtree: true, attributeFilter: ['inert'] })
  })
}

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
  await skipRoundIntro(page)
  await page.goto('./')
  await page.locator('#name').fill(name)
  if (code) {
    await page.locator('#join').click()
    await page.locator('#code').fill(code)
  }
  await page.locator('main .primary').click()
  return page
}

async function chooseLanguage(page: Page, language: 'it' | 'en') {
  await page.locator('#settings-open').click()
  await page.locator('#language').selectOption(language)
  await page.locator('#settings button').click()
}

async function waitForSorting(page: Page) {
  await expect(page.locator('.board:not([inert]) #cards')).toBeVisible({ timeout: 10000 })
}

test('Round intro holds the poles for four seconds before revealing the words', async ({ page }) => {
  await page.goto('./')
  await page.locator('#name').fill('Ada')
  await page.locator('main .primary').click()
  await page.getByText('Start practice').click()
  const poles = page.locator('.board .pole')
  const cards = page.locator('#cards')
  const confirm = page.locator('.confirm-order')
  await expect(poles).toHaveCount(2)
  await expect(cards).toHaveCSS('opacity', '0')
  await expect(confirm).toHaveCSS('opacity', '0')
  const initial = await poles.evaluateAll(nodes => nodes.map(node => ({
    x: node.getBoundingClientRect().left,
    y: node.getBoundingClientRect().top,
    delay: node.getAnimations()[0]?.effect?.getTiming().delay
  })))
  expect(initial[0].x).toBeCloseTo(initial[1].x, 1)
  expect(initial.map(pole => pole.delay)).toEqual([4000, 4000])
  await waitForSorting(page)
  const finalY = await poles.evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().top))
  expect(finalY[0]).toBeLessThan(initial[0].y)
  expect(finalY[1]).toBeGreaterThan(initial[1].y)
  await expect(cards).toHaveCSS('opacity', '1')
  await expect(confirm).toHaveCSS('opacity', '1')
})

test('Double tap skips the round intro', async ({ browser }) => {
  const page = await browser.newPage({ hasTouch: true, isMobile: true })
  await page.goto('./')
  await page.locator('#name').fill('Ada')
  await page.locator('main .primary').click()
  await page.getByText('Start practice').click()
  await expect(page.locator('.board[inert]')).toBeVisible()
  await page.touchscreen.tap(180, 320)
  await expect(page.locator('#cards')).toHaveCSS('opacity', '0')
  await page.touchscreen.tap(180, 320)
  await expect(page.locator('.board:not([inert]) #cards')).toHaveCSS('opacity', '1', { timeout: 1000 })
  await expect(page.locator('.confirm-order')).toHaveCSS('opacity', '1')
  await page.close()
})

async function drag(page: Page) {
  await waitForSorting(page)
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
  test('Full game with ' + count + ' players', async ({ browser }) => {
    const host = await enter(browser, names[0])
    const code = await host.locator('#copy b').innerText()
    const pages = [host]
    for (const name of names.slice(1,count)) {
      const guest = await enter(browser,name,code)
      await expect(guest.locator('#copy b')).toHaveText(code)
      pages.push(guest)
    }
    await host.locator('#round-count').selectOption(String(count))
    await host.getByText('Start game').click()
    for (let turn=0;turn<count;turn++) {
      for (const [i,page] of pages.entries()) {
        await expect(page.locator('#cards button')).toHaveCount(7)
        await expect(page.locator('.board .row')).toContainText(turn===i ? 'You are the Master' : 'Master · '+names[turn])
        expect(await page.locator('#cards button').allTextContents()).toEqual(await host.locator('#cards button').allTextContents())
        expect(await page.evaluate(() => document.body.scrollWidth <= innerWidth)).toBe(true)
      }
      if (turn === 0 && count > 2) {
        const guest = pages[1]
        await guest.getByRole('button', { name: 'Standings', exact: true }).click()
        await expect(guest.locator('#ranking-dialog .person b')).toHaveText(Array(count).fill('0'))
        await guest.getByRole('button', { name: 'Close', exact: true }).click()
      }
      await drag(host)
      await host.getByRole('button', { name: 'Confirm', exact: true }).click()
      await expect(host.getByText('Waiting for others')).toBeVisible()
      for (const page of pages.slice(1)) {
        const messages = frames.get(page)!
        expect(messages.length).toBeGreaterThan(0)
        expect(messages.filter(m => JSON.parse(m).state?.phase !== 'results').join('')).not.toContain('"order":')
        await page.getByRole('button', { name: 'Confirm', exact: true }).click()
      }
      const master = pages[turn]
      for (const [i, page] of pages.entries()) {
        await expect(page.locator('.reveal-card')).toHaveCount(count * 7)
        const firstBoards = page.locator('.reveal-board .board-player b')
        await expect(firstBoards.first()).toHaveText(names[i])
        if (i !== turn) {
          await expect(firstBoards.nth(1)).toHaveText(names[turn])
          await expect(page.locator('.reveal-board').first()).toBeInViewport({ ratio: 0.99 })
          await expect(page.locator('.is-master')).toBeInViewport({ ratio: 0.99 })
        }
        await expect(page.locator('.card-front').filter({ hasText: /./ })).toHaveCount(0)
        await expect(page.locator('.reveal-action:visible')).toHaveCount(page === master ? 1 : 0)
      }
      if (count > 2) {
        const boards = master.locator('.reveal-boards')
        await boards.evaluate(el => { el.scrollLeft = el.scrollWidth })
        const masterBoard = master.locator('.is-master')
        const viewport = (await boards.boundingBox())!
        expect((await masterBoard.boundingBox())!.x).toBeCloseTo(viewport.x, 0)
        expect(await boards.evaluate(el => el.scrollLeft)).toBeGreaterThan(0)
      }
      const sequence = [1,7,2,6,3,5,4]
      for (const [step, card] of sequence.entries()) {
        await master.getByRole('button', { name: 'Reveal card ' + card }).click()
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
        await expect(page.locator('.is-master .round-points')).toHaveText((turn === 0 || count===2 ? 12 : 24) + ' points')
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
      await host.getByRole('button', { name: 'Round summary' }).click()
      for (const page of pages) {
        await expect(page.locator('#summary-title')).toHaveText('Round summary')
        if (count === 2) {
          await expect(page.locator('.affinity, main .ranking-list, #ranking-open:visible')).toHaveCount(0)
          await expect(page.locator('.score-chart b')).toHaveText(Array(turn + 1).fill('12 / 24'))
        } else if (count === 4) {
          await expect(page.locator('.affinity')).toHaveText(/No single pair was the closest match/)
        } else {
          await expect(page.locator('.affinity-names')).toHaveText('Bruno and Carla')
        }
      }
      if (turn+1<count) await host.getByText('Next round').click()
    }
    if (count === 2) {
      await expect(host.locator('.round-outcome')).toHaveText('Total score · 24')
      await host.setViewportSize({ width: 320, height: 740 })
      const exit = (await host.locator('#leave').boundingBox())!
      expect(exit.x + exit.width).toBeLessThanOrEqual(320)
    } else {
      await expect(host.locator('.round-outcome')).toHaveText('Tie · ' + names.slice(1, count).join(', '))
      const totals = Array(count - 1).fill(String(12 + 24 * (count - 1))).concat(String(12 * count))
      await expect(host.locator('.round-summary .person b')).toHaveText(totals)
    }
    await host.getByText('Back to room').click()
    for (const page of pages) await expect(page.locator('#copy')).toBeVisible()
    for (const page of pages) await page.close()
  })
}

test('Unknown code', async ({browser}) => {
  const page = await enter(browser,'Eva','999999')
  await expect(page.locator('#notice')).toContainText('Room not found')
})

test('Automatic reconnection, drafts, submissions and results after reload', async ({browser}) => {
  const host = await enter(browser,'Ada')
  const code = await host.locator('#copy b').innerText()
  const guest = await enter(browser,'Bruno',code)
  await host.getByText('Start game').click()
  await expect(guest.locator('#room-code')).toHaveText(code)
  await expect(guest.locator('html')).toHaveCSS('overscroll-behavior-y', 'none')
  const guestCard = guest.locator('#cards button').first()
  await waitForSorting(guest)
  await guestCard.press('ArrowDown')
  const guestLabel = await guestCard.getAttribute('aria-label')
  await guest.reload()
  await waitForSorting(guest)
  await expect(guest.getByRole('button', { name: guestLabel! })).toBeVisible()
  await guest.getByRole('button', { name: 'Confirm', exact: true }).click()
  await expect(guest.getByText('Waiting for others')).toBeVisible()
  await guest.reload()
  await expect(guest.getByText('Waiting for others')).toBeVisible()
  await host.emulateMedia({ reducedMotion:'reduce' })
  const card = host.locator('#cards button').first()
  await card.press('ArrowDown')
  await expect(card.locator('span')).toHaveText('2')
  await card.dragTo(host.locator('#cards button').last())
  await expect(card.locator('span')).toHaveText('7')
  const hostLabel = await card.getAttribute('aria-label')
  await host.reload()
  await waitForSorting(host)
  await expect(host.locator('#room-code')).toHaveText(code)
  await expect(host.getByRole('button', { name: hostLabel! })).toBeVisible()
  await expect(guest.getByText('Waiting for others')).toBeVisible()
  await host.getByRole('button', { name: 'Confirm', exact: true }).click()
  await host.getByRole('button', { name: 'Reveal card 1' }).click()
  await expect(guest.locator('.is-revealed')).toHaveCount(2)
  await host.reload()
  await expect(host.locator('.is-revealed')).toHaveCount(2)
  for (const position of [7,2,6,3,5,4]) {
    await host.getByRole('button', { name: 'Reveal card ' + position }).click()
  }
  await expect(guest.locator('.is-revealed')).toHaveCount(14)
  const scores = ['14 points','14 points']
  await expect(host.locator('.round-points')).toHaveText(scores)
  await host.reload()
  await expect(host.locator('.round-points')).toHaveText(scores)
  await expect(guest.locator('.round-points')).toHaveText(scores)
  await host.getByRole('button', { name: 'Round summary' }).click()
  await expect(guest.locator('#summary-title')).toBeVisible()
  await guest.reload()
  await expect(guest.locator('.score-chart b')).toHaveText('14 / 24')
  await host.locator('#leave').click()
  await host.locator('#confirm button[value=ok]').click()
  await expect(host.locator('h1')).toHaveText('Gravito')
  await expect(guest.locator('#notice')).toContainText('The room has been closed')
  await host.reload()
  await expect(host.locator('h1')).toHaveText('Gravito')
  await guest.close()
  await host.close()
})

test('Tapping outside closes dialogs without confirming departure', async ({ browser }) => {
  const host = await enter(browser,'Ada')
  await expect(host.locator('#room-code')).not.toBeEmpty()
  for (const [button, dialog] of [['#help', '#rules'], ['#leave','#confirm']]) {
    await host.locator(button).tap()
    await expect(host.locator(dialog)).toBeVisible()
    await host.touchscreen.tap(2, 2)
    await expect(host.locator(dialog)).toBeHidden()
    await expect(host.getByRole('heading', { name: 'Room' })).toBeVisible()
  }
  await host.close()
})

test('Manifest, cache and offline startup', async () => {
  const context = await chromium.launchPersistentContext('', {executablePath: process.env.PWA_CHROMIUM_PATH || process.env.CHROMIUM_PATH})
  const page = context.pages()[0] || await context.newPage()
  await skipRoundIntro(page)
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
  await page.locator('#offline-practice').click()
  for (let turn = 1; turn <= 5; turn++) {
    await expect(page.locator('#cards button')).toHaveCount(7)
    await waitForSorting(page)
    await page.locator('#cards button').first().press('ArrowDown')
    await page.locator('.confirm-order').click()
    await page.getByRole('button', { name: turn === 5 ? 'Finish practice' : 'Next round' }).click()
  }
  await expect(page.locator('#offline-practice')).toBeVisible()
  await context.close()
})

test('Game with GravitAI as Master and explanations', async ({ browser }) => {
  const mock = process.env.GRAVITO_TEST_AI_MOCK === '1' && !process.env.GRAVITO_TEST_URL
  const live = process.env.GRAVITO_TEST_LIVE_AI === '1' && !!process.env.GRAVITO_TEST_URL
  test.skip(!mock && !live, 'Requires the isolated mock runtime or explicit live acceptance')
  const rounds = live ? 1 : 2
  const pin = mock ? '01234567' : process.env.GRAVITO_AI_ACCESS_PIN
  if (!pin) throw new Error('Missing local AI access credential')
  const host = await enter(browser, 'Ada AI Test')
  await expect(host.getByText('Start practice')).toBeEnabled()
  await host.getByRole('button', { name: 'Add AI' }).click()
  const field = host.getByLabel('AI access code')
  await expect(field).toHaveAttribute('inputmode', 'numeric')
  await expect(field).toHaveAttribute('pattern', '[0-9]{8}')
  await field.evaluate((input, value) => { (input as HTMLInputElement).value = value }, pin)
  await host.getByRole('button', { name: 'Add', exact: true }).click()
  await expect(host.getByText('GravitAI', { exact: true })).toBeVisible()
  if (mock) {
    await host.locator('#ai-remove').click()
    await expect(host.locator('#ai-add')).toBeVisible()
    await host.reload()
    await host.locator('#ai-add').click()
    await expect(host.locator('#ai-remove')).toBeVisible()
    await host.locator('#ai-remove').click()
    await host.evaluate(() => localStorage.setItem('gravito:ai-pin', '87654321'))
    await host.locator('#ai-add').click()
    await expect(field).toBeVisible()
    expect(await host.evaluate(() => localStorage.getItem('gravito:ai-pin'))).toBeNull()
    await field.fill(pin)
    await host.locator('#ai-form button').click()
    await expect(host.locator('#ai-remove')).toBeVisible()
  }
  await host.getByLabel('Rounds').selectOption(String(rounds))
  await host.getByRole('button', { name: 'Start game' }).click()
  for (let turn = 1; turn <= rounds; turn++) {
    await expect(host.locator('.master-badge')).toHaveText(turn === 1 ? 'You are the Master' : 'Master · GravitAI')
    await host.getByRole('button', { name: 'Confirm', exact: true }).click()
    await expect(host.getByRole('button', { name: 'Reveal card 1' })).toBeVisible({ timeout: 22_000 })
    await expect(host.locator('#ai-explanation')).toBeHidden()
    const before = frames.get(host)!.map(frame => JSON.parse(frame).state)
      .filter(s => s?.turn === turn && s.phase === 'revealing')
    expect(before.every(s => s.revealed.length === 0)).toBe(true)
    for (const [step, position] of [1, 7, 2, 6, 3, 5, 4].entries()) {
      await host.getByRole('button', { name: 'Reveal card ' + position }).click()
      await expect(host.locator('.is-revealed')).toHaveCount(2 * (step + 1))
      await expect(host.locator('#ai-explanation p')).toHaveText(mock ? /^Sample association / : /.+/)
      if (mock && turn === 1 && step === 0) {
        await chooseLanguage(host, 'it')
        await expect(host.locator('#ai-explanation p')).toHaveAttribute('lang', 'en')
        await expect(host.locator('#ai-explanation')).toContainText('Nuova lingua dal prossimo turno')
        await chooseLanguage(host, 'en')
      }
      if (turn === 2 && step === 0) {
        const latest = await host.locator('#ai-explanation p').innerText()
        await host.reload()
        await expect(host.locator('#ai-explanation p')).toHaveText(latest)
        await expect(host.locator('.is-master .board-player b')).toHaveText('GravitAI')
      }
    }
    const first = host.locator('.is-master .explain-card').first()
    await first.click()
    await expect(first).toHaveAttribute('aria-pressed', 'true')
    if (mock) await expect(host.locator('#ai-explanation p')).toHaveText('Sample association ' + await first.getAttribute('data-word'))
    await expect(host.locator('.round-points')).toHaveText([/^\d+ points$/, /^\d+ points$/])
    await host.getByRole('button', { name: 'Round summary' }).click()
    await host.locator('.ai-history > summary').click()
    await expect(host.locator('.ai-history details')).toHaveCount(7)
    if (turn < rounds) await host.getByRole('button', { name: 'Next round' }).click()
  }
  await expect(host.locator('.round-outcome')).toHaveText(/^Total score · \d+$/)
  await host.locator('#leave').click()
  await host.locator('#confirm button[value=ok]').click()
  await expect(host.locator('h1')).toHaveText('Gravito')
  await host.close()
})

test('Solo practice without AI or standings', async ({ browser }) => {
  const host = await enter(browser, 'Ada')
  await host.getByLabel('Rounds').selectOption('2')
  await host.getByText('Start practice').click()
  for (let turn = 1; turn <= 2; turn++) {
    await expect(host.locator('#ranking-open')).toBeHidden()
    await host.getByRole('button', { name: 'Confirm', exact: true }).click()
    if (turn === 1) {
      await expect(host.getByText('Round complete')).toBeVisible()
      await host.reload()
    }
    await host.getByText(turn === 1 ? 'Next round' : 'Back to room').click()
  }
  await expect(host.getByText('Start practice')).toBeEnabled()
  await host.close()
})

test('Ten players, offline recovery and Master rotation', async ({ browser }) => {
  const host = await enter(browser, 'Host')
  const code = await host.locator('#copy b').innerText()
  await host.getByLabel('Rounds').selectOption('2')
  const firstGuest = await enter(browser, 'Player 1', code)
  await expect(firstGuest.locator('#copy b')).toHaveText(code)
  const guests = [firstGuest, ...await Promise.all(Array.from({ length: 8 }, (_, i) =>
    enter(browser, 'Player ' + (i + 2), code)))]
  const confirmOrder = (page: Page) => page.getByRole('button', { name: 'Confirm', exact: true })
  async function revealRound(master: Page) {
    for (const position of [1, 7, 2, 6, 3, 5, 4])
      await master.getByRole('button', { name: 'Reveal card ' + position }).click()
  }
  await expect(host.getByText('Players (10)', { exact: true })).toBeVisible()

  await host.getByText('Start game').click()
  await waitForSorting(firstGuest)
  await firstGuest.locator('#cards button').first().press('ArrowDown')
  const draft = await firstGuest.locator('#cards button').first().getAttribute('aria-label')
  await firstGuest.waitForFunction(() => !!navigator.serviceWorker.controller)
  await firstGuest.context().setOffline(true)
  await firstGuest.reload()
  await expect(host.locator('#interrupt')).toContainText('Offline · Player 1')
  await expect(firstGuest.locator('#notice')).toContainText('You are offline')
  await firstGuest.context().setOffline(false)
  await expect(firstGuest.getByRole('button', { name: draft!, exact: true })).toBeVisible({ timeout: 22000 })
  await expect(host.locator('#interrupt')).toBeEmpty()

  const players = [host, ...guests]
  await Promise.all(players.map(page => confirmOrder(page).click()))
  await revealRound(host)
  for (const page of players) await expect(page.locator('.reveal-card.is-revealed')).toHaveCount(70)
  await host.getByRole('button', { name: 'Round summary' }).click()
  await host.getByRole('button', { name: 'Next round' }).click()

  await expect(firstGuest.locator('main .master-badge')).toHaveText('You are the Master')
  await Promise.all(guests.map(page => confirmOrder(page).click()))
  await expect(firstGuest.getByText('Waiting for others')).toBeVisible()
  await host.reload()
  await expect(host.locator('#room-code')).toHaveText(code)
  await expect(confirmOrder(host)).toBeVisible({ timeout: 22000 })
  await expect(firstGuest.getByText('Waiting for others')).toBeVisible()
  await expect(host.locator('#interrupt')).toBeEmpty({ timeout: 22000 })
  await confirmOrder(host).click()
  await revealRound(firstGuest)
  await host.getByRole('button', { name: 'Round summary' }).click()
  for (const page of players) {
    await expect(page.locator('main .ranking-list .person')).toHaveCount(10)
    await expect(page.getByText('Final standings', { exact: true })).toBeVisible()
  }
  await Promise.all(players.map(page => page.close()))
})

test('Offline practice keeps a disconnected player’s room and draft', async ({ browser }) => {
  const host = await enter(browser, 'Nina')
  const code = await host.locator('#copy b').innerText()
  await host.getByText('Start practice').click()
  const card = host.locator('#cards button').first()
  await waitForSorting(host)
  await card.press('ArrowDown')
  const draft = await card.getAttribute('aria-label')
  await host.context().setOffline(true)
  await host.locator('#offline-practice').click()
  await expect(host.locator('#room-code')).toBeHidden()
  await waitForSorting(host)
  await card.press('ArrowDown')
  await host.context().setOffline(false)
  await host.locator('#leave').click()
  await host.locator('#confirm button[value=ok]').click()
  await expect(host.locator('#room-code')).toHaveText(code)
  await waitForSorting(host)
  await expect(host.getByRole('button', { name: draft!, exact: true })).toBeVisible()
  await host.close()
})

test('A client with an older deck translates new words and poles from the room', async ({ page }) => {
  await page.routeWebSocket('**/api/rooms/**', socket => {
    const server = socket.connectToServer()
    server.onMessage(data => {
      if (typeof data !== 'string' || !data.startsWith('{')) return socket.send(data)
      const frame = JSON.parse(data)
      const state = frame.state
      if (state?.phase === 'sorting') {
        // Simulate two cards introduced after this client was installed.
        for (const [keys, english, italian] of [
          [state.words, 'A weather vane', 'Una banderuola'],
          [state.poles, 'A drawbridge', 'Un ponte levatoio'],
        ]) {
          const label = state.cardLabels.find(([key]: string[]) => key === keys[0])
          keys[0] = label[0] = english
          label[1] = italian
        }
      }
      socket.send(JSON.stringify(frame))
    })
  })
  await skipRoundIntro(page)
  await page.goto('./')
  await page.locator('#name').fill('Ada')
  await page.locator('main .primary').click()
  await page.getByText('Start practice').click()
  await waitForSorting(page)
  const word = page.locator('#cards b').first()
  const pole = page.locator('.pole').first()
  await expect(word).toHaveText('A weather vane')
  await chooseLanguage(page, 'it')
  await expect(word).toHaveText('Una banderuola')
  await expect(pole).toHaveText('Un ponte levatoio')
  await chooseLanguage(page, 'en')
  await expect(word).toHaveText('A weather vane')
  await expect(pole).toHaveText('A drawbridge')
})

test('Mixed-language rooms preserve cards, drafts and scores across language changes', async ({ browser }) => {
  const host = await enter(browser, 'Ada')
  const code = await host.locator('#copy b').innerText()
  const guest = await enter(browser, 'Bruno', code)
  await chooseLanguage(guest, 'it')
  await expect(guest.locator('html')).toHaveAttribute('lang', 'it')
  await expect(guest.locator('h1')).toHaveText('Stanza')
  await expect(host.locator('h1')).toHaveText('Room')
  for (const width of [320, 375, 550, 768]) {
    await guest.setViewportSize({ width, height: 740 })
    expect(await guest.evaluate(() => document.body.scrollWidth <= innerWidth)).toBe(true)
  }
  await guest.setViewportSize({ width: 375, height: 740 })
  await guest.getByRole('button', { name: 'Regolamento' }).click()
  await expect(guest.locator('#rules')).toContainText('GravitAI')
  await guest.getByText('Ho capito').click()
  await host.getByText('Start game').click()
  const cards = guest.locator('#cards button')
  await expect(cards).toHaveCount(7)
  const italian = await cards.locator('b').allTextContents()
  const poles = await guest.locator('.pole').allTextContents()
  await waitForSorting(guest)
  await cards.first().press('ArrowDown')
  await chooseLanguage(guest, 'en')
  await expect(cards.nth(1)).toHaveAttribute('aria-label', /position 2$/)
  await chooseLanguage(guest, 'it')
  await guest.reload()
  await waitForSorting(guest)
  await expect(cards.nth(1)).toHaveAttribute('aria-label', /posizione 2$/)
  await expect(guest.locator('.pole')).toHaveText(poles)
  await cards.nth(1).press('ArrowUp')
  await guest.getByRole('button', { name: 'Conferma', exact: true }).click()
  await host.getByRole('button', { name: 'Confirm', exact: true }).click()
  for (const position of [1, 7, 2, 6, 3, 5, 4])
    await host.getByRole('button', { name: 'Reveal card ' + position }).click()
  await expect(guest.locator('.round-points')).toHaveText(['24 punti', '24 punti'])
  const labels = italian
  await expect(guest.locator('.is-master .card-front')).toHaveText(labels)
  await host.getByRole('button', { name: 'Round summary' }).click()
  await expect(guest.locator('.score-chart')).toContainText('Turno 1')
  await expect(guest.locator('.score-chart b')).toHaveText('24 / 24')
  await guest.close()
  await host.close()
})

test('Italian browser defaults and validation follow the selected language', async ({ browser }) => {
  const page = await browser.newPage({ locale: 'it-IT', viewport: { width: 320, height: 640 } })
  await page.goto('./')
  await expect(page.locator('#language')).toHaveValue('it')
  await page.getByRole('button', { name: 'Crea una stanza', exact: true }).click()
  const validation = () => page.locator('#name').evaluate(el => (el as HTMLInputElement).validationMessage)
  expect(await validation()).toBe('Inserisci il tuo nome.')
  await page.locator('#name').fill('Ada')
  await chooseLanguage(page, 'en')
  await expect(page.locator('#name')).toHaveValue('Ada')
  await page.reload()
  await expect(page.locator('#language')).toHaveValue('en')
  await page.getByRole('button', { name: 'Create a room', exact: true }).click()
  expect(await validation()).toBe('Enter your name.')
  await page.close()
})

test('Sound preferences, reduced motion and sorting on a small screen', async ({ browser }) => {
  const page = await enter(browser, 'Nina')
  await page.setViewportSize({width: 320, height: 640})
  await page.locator('#settings-open').click()
  const sound = page.locator('#sound')
  await expect(sound).toBeChecked()
  await sound.click()
  await page.locator('#theme').click()
  await page.locator('#haptics').click()
  await page.locator('#settings button').click()
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.getByText('Start practice').click()
  await page.waitForSelector('#cards')
  await page.reload()
  await waitForSorting(page)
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
  await expect(sound).not.toBeChecked()
  await expect(page.locator('html')).toHaveClass(/light/)
  await expect(page.locator('#haptics')).not.toBeChecked()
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

test('Permanent GravitAI and next-round language preference', async ({ browser }) => {
  test.skip(process.env.GRAVITO_TEST_AI_MOCK !== '1' || !!process.env.GRAVITO_TEST_URL)
  const host = await enter(browser, 'Ada')
  const option = host.locator('#permanent-ai')
  await expect(option).toHaveCount(0)
  await host.locator('#ai-add').click()
  await host.getByLabel('AI access code').fill('01234567')
  await host.locator('#ai-form button').click()
  await expect(option).toBeVisible()
  await expect(option).not.toBeChecked()
  await expect(host.locator('.person #permanent-ai')).toHaveCount(1)
  await option.check()
  await host.getByLabel('Cards', { exact: true }).selectOption('9')
  await host.getByLabel('Rounds').selectOption('2')
  await host.getByText('Start game').click()
  for (const turn of [1, 2]) {
    await expect(host.locator('#cards button')).toHaveCount(9)
    await expect(host.locator('#interrupt')).toBeEmpty()
    await expect(host.locator('.master-badge')).toContainText('GravitAI')
    await host.locator('main .primary').click()
    await expect(host.locator('.reveal-action:visible')).toHaveCount(1)
    if (turn === 1) await chooseLanguage(host, 'it')
    for (let i = 0; i < 9; i++) {
      await host.locator('.reveal-action:visible').click()
      await expect(host.locator('.explain-card')).toHaveCount(2 * (i + 1))
    }
    await expect(host.locator('#ai-explanation p')).toHaveAttribute('lang', turn === 1 ? 'en' : 'it')
    await expect(host.locator('.is-master .round-points')).toBeHidden()
    const rows = await host.locator('.board-cards').evaluateAll(boards => boards.map(b => b.getBoundingClientRect().top))
    expect(rows[0]).toBeCloseTo(rows[1])
    const revealed = frames.get(host)!.map(frame => JSON.parse(frame).state)
      .find(s => s?.turn === turn && s.revealed?.length === 9)
    expect(Object.keys(revealed.revealed[0].explanations)).toEqual([turn === 1 ? 'en' : 'it'])
    await host.locator('#recap-controls button').click()
    await expect(host.locator('main .ranking-list')).toHaveCount(0)
    await expect(host.locator('.score-chart b')).toHaveText(Array(turn).fill('0 / 40'))
    await host.locator('main .primary').click()
  }
  await host.locator('#ai-remove').click()
  await expect(option).toHaveCount(0)
  await host.close()
})

test('Three cards, static edge poles and a full bar for matching orders', async ({ browser }) => {
  const host = await enter(browser, 'Nina')
  await host.setViewportSize({ width: 1280, height: 800 })
  const guest = await enter(browser, 'Pio', await host.locator('#copy b').innerText())
  await host.locator('#card-count').selectOption('3')
  await expect(guest.locator('.game-settings')).toContainText('Cards 3')
  await expect(host.locator('.mass canvas').first()).toBeVisible()
  await host.getByText('Start game').click()
  await expect(host.locator('#cards button')).toHaveCount(3)
  await expect(host.locator('.mass').first()).toBeVisible()
  await expect(host.locator('.mass canvas').first()).toBeHidden()
  await host.locator('.confirm-order').click()
  await expect(host.locator('.mass canvas').first()).toBeVisible()
  await guest.locator('.confirm-order').click()
  for (const i of [1, 3, 2]) await host.getByRole('button', { name: 'Reveal card ' + i }).click()
  await host.getByRole('button', { name: 'Round summary' }).click()
  await expect(guest.locator('.score-chart b')).toHaveText('4 / 4')
  await expect(guest.locator('.track div')).toHaveJSProperty('offsetWidth', await guest.locator('.track').evaluate(el => el.clientWidth))
  await guest.close()
  await host.close()
})

test('Word draw is selected by the host and localized for guests', async ({ browser }) => {
  const host = await enter(browser, 'Ada')
  const guest = await enter(browser, 'Bruno', await host.locator('#copy b').innerText())
  await chooseLanguage(guest, 'it')
  const selector = host.getByRole('combobox', { name: 'Word draw' })
  await expect(selector).toHaveValue('balanced')
  await expect(guest.locator('#draw-mode')).toHaveCount(0)
  const label = guest.locator('.draw-setting label')
  await expect(label).toContainText('Equilibrata')
  await selector.selectOption('close')
  await expect(label).toContainText('Affine')
  await selector.selectOption('random')
  await expect(label).toContainText('Casuale')
  await host.locator('#card-count').selectOption('5')
  await expect(guest.locator('.game-settings')).toContainText('5')
  await expect(label).toContainText('Casuale')
  await host.getByText('Start game').click()
  await expect(guest.locator('#cards button')).toHaveCount(5, { timeout: 15000 })
  await guest.close()
  await host.close()
})
