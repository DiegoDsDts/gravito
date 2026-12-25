import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { unstable_dev } from 'wrangler'

const pin = '01234567'
const directory = await mkdtemp(path.join(os.tmpdir(), 'gravito-ai-'))
const sockets = []
let worker

async function start() {
  worker = await unstable_dev('tests/ai-worker.ts', {
    config: 'tests/wrangler.mock.jsonc', ip: '127.0.0.1', port: 0, persist: true,
    persistTo: directory, experimental: { disableExperimentalWarning: true },
  })
}
async function control(action, mode) {
  const response = await fetch(`http://127.0.0.1:${worker.port}/api/test/${action}`, {
    method: 'POST', body: mode,
  })
  assert.ok(response.ok)
  return response.json()
}
function client(code, name, mode, token = crypto.randomUUID()) {
  const origin = `http://127.0.0.1:${worker.port}`
  const socket = new WebSocket(`ws://127.0.0.1:${worker.port}/api/rooms/${code}?${
    new URLSearchParams({ name, mode })
  }`, { headers: { Origin: origin }, protocols: [token] })
  sockets.push(socket)
  const frames = []
  socket.addEventListener('message', ({ data }) => {
    assert.ok(!data.includes(pin) && !data.includes('local-mock-only'))
    const frame = JSON.parse(data)
    if (frame.type === 'state' && frame.state.phase !== 'results') {
      assert.deepEqual(frame.state.results, [])
      assert.equal((data.match(/"explanations":/g) ?? []).length, frame.state.revealed?.length ?? 0)
      assert.ok(!data.includes('"decision"') && !data.includes('"order"'))
    }
    frames.push(frame)
  })
  async function receive(predicate, label) {
    for (let i = 0; i < 1040; i++) {
      const index = frames.findIndex(predicate)
      if (index >= 0) return frames.splice(0, index + 1).at(-1)
      await delay(25)
    }
    assert.fail(`Missing response: ${label}`)
  }
  return {
    token,
    send: (type, roundId = '', fields = {}) => socket.send(JSON.stringify({ type, roundId, ...fields })),
    receive,
    state: async (predicate = () => true) =>
      (await receive(frame => frame.type === 'state' && predicate(frame.state), 'room state')).state,
    notice: () => receive(frame => frame.type === 'notice', 'notice'),
    close: () => socket.close(),
  }
}
async function enter(code, guestCount = 0) {
  const host = client(code, 'Host', 'create')
  await host.state()
  const guests = []
  for (let i = 0; i < guestCount; i++) {
    const guest = client(code, 'Guest ' + i, 'join')
    await guest.state()
    guests.push(guest)
  }
  return { host, guests }
}
async function add(host) {
  host.send('ai-add', '', { pin })
  return (await host.state(s => s.players.some(p => p.ai))).players.find(p => p.ai)
}
async function configure(host, rounds) {
  host.send('configure', '', { rounds, cardCount: 7 })
  await host.state(s => s.rounds === rounds)
}
async function play(host, guests, state, bot) {
  const clients = [host, ...guests]
  const { roundId, words, master } = state
  const masterIndex = state.players.findIndex(p => p.id === master)
  for (const [i, client] of clients.entries())
    client.send('submit', roundId, { order: i ? [...words].reverse() : words })
  const revealing = await host.state(s => s.phase === 'revealing')
  assert.deepEqual(revealing.revealed, [])
  const controller = master === bot.id ? host : clients[masterIndex]
  guests[0]?.send('reveal', 'wrong-round', { position: 0, step: 0 })
  controller.send('reveal', roundId, { position: 2, step: 0 })
  let done
  for (const [step, position] of [0, 6, 1, 5, 2, 4, 3].entries()) {
    controller.send('reveal', roundId, { position, step })
    done = await host.state(s => s.revealed?.length === step + 1)
    for (const item of done.revealed) {
      const expected = { en: 'Sample association ' + item.word }
      if (guests.length) expected.it = 'Associazione di prova ' + item.word
      assert.deepEqual(item.explanations, expected)
    }
  }
  assert.equal(done.phase, 'results')
  if (guests.length) await guests.at(-1).state(s => s.phase === 'results')
  assert.deepEqual(done.results.find(r => r.id === bot.id).order, [...words].reverse())
  assert.deepEqual(done.results.map(r => r.distance), Array(clients.length + 1).fill(24))
  host.send('summary', roundId)
  await host.state(s => s.summaryShown)
  return roundId
}
async function measured(calls) {
  for (let i = 0; i < 160; i++) {
    const result = await control('stats')
    if (result.calls >= calls) return result
    await delay(25)
  }
  assert.fail('Mock call did not start')
}

try {
  await start()
  await control('control', 'slow')
  const solo = await enter('100001')
  solo.host.send('configure', '', { rounds: 2, cardCount: 7 })
  assert.equal((await solo.host.state(s => s.rounds === 2)).phase, 'lobby')
  for (const malformed of ['old-style-code-with-letters', '1234567', '123456789', '12345678\n', 12345678]) {
    solo.host.send('ai-add', '', { pin: malformed })
    assert.equal((await solo.host.notice()).message, 'Invalid action.')
  }
  solo.host.send('ai-add', '', { pin: '87654321' })
  assert.match((await solo.host.notice()).message, /Invalid AI code/)
  let bot = await add(solo.host)
  solo.host.send('ai-add', '', { pin })
  solo.host.send('next')
  const round = await solo.host.state(s => s.phase === 'sorting')
  assert.equal(round.players.length, 2)
  assert.equal(round.aiStatus, undefined)
  await measured(1)
  solo.host.close()
  solo.host = client('100001', 'Host', 'resume', solo.host.token)
  const resumed = await solo.host.state(s => s.roundId === round.roundId)
  assert.equal(resumed.aiStatus, undefined)
  const first = await play(solo.host, [], resumed, bot)
  assert.equal((await control('stats')).calls, 1)
  await worker.stop()
  await start()
  solo.host = client('100001', 'Host', 'resume', solo.host.token)
  const restored = await solo.host.state(s => s.summaryShown)
  assert.equal(restored.revealed.length, 7)
  assert.equal((await control('stats')).calls, 1)
  await control('control', 'ok')
  solo.host.send('next', first)
  const second = await solo.host.state(s => s.turn === 2)
  assert.equal(second.master, bot.id)
  await play(solo.host, [], second, bot)
  solo.host.send('leave')

  const group = await enter('100002', 2)
  group.guests[0].send('ai-add', '', { pin })
  await group.guests[0].notice()
  bot = await add(group.host)
  group.host.send('ai-remove')
  await group.host.state(s => !s.players.some(p => p.ai))
  bot = await add(group.host)
  group.guests[0].send('language', '', { language: 'it' })
  await configure(group.host, 1)
  group.host.send('next')
  await play(group.host, group.guests, await group.host.state(s => s.phase === 'sorting'), bot)
  group.host.send('leave')

  const locked = await enter('100003')
  for (let i = 0; i < 5; i++) {
    locked.host.send('ai-add', '', { pin: '87654321' })
    assert.match((await locked.host.notice()).message, /Invalid AI code/)
  }
  locked.host.send('ai-add', '', { pin })
  await locked.host.notice()
  locked.host.send('leave')

  const broken = await enter('100004')
  await add(broken.host)
  await control('control', 'invalid')
  broken.host.send('next')
  const startBroken = await broken.host.state(s => s.phase === 'sorting')
  broken.host.send('submit', startBroken.roundId, { order: startBroken.words })
  let failure = await broken.host.state(s => s.aiStatus?.state === 'failed')
  assert.equal(failure.aiStatus.canRetry, true)
  assert.equal(failure.players[1].ready, false)
  const before = await control('stats')
  await control('control', 'outage')
  broken.host.send('ai-retry', failure.roundId)
  broken.host.send('ai-retry', failure.roundId)
  failure = await broken.host.state(s => s.aiStatus?.state === 'failed' && !s.aiStatus.canRetry)
  const after = await control('stats')
  assert.equal(after.calls - before.calls, 1)
  assert.equal(after.ledger[0].amount - before.ledger[0].amount, 1_536_000)
  broken.host.send('ai-abandon', failure.roundId)
  await broken.host.state(s => s.phase === 'lobby' && s.players.length === 1)
  broken.host.send('leave')

  const late = await enter('100005')
  await add(late.host)
  await control('control', 'slow')
  late.host.send('next')
  const pending = await late.host.state(s => s.phase === 'sorting')
  await measured(after.calls + 1)
  late.host.send('ai-abandon', pending.roundId)
  await late.host.state(s => s.phase === 'lobby' && s.players.length === 1)
  await delay(3600)
  late.host.send('configure', '', { rounds: 2, cardCount: 7 })
  assert.equal((await late.host.state(s => s.rounds === 2)).phase, 'lobby')
  late.host.send('leave')

  const interrupted = await enter('100008')
  await add(interrupted.host)
  interrupted.host.send('next')
  const active = await interrupted.host.state(s => s.phase === 'sorting')
  interrupted.host.send('submit', active.roundId, { order: active.words })
  await measured(after.calls + 2)
  await worker.stop()
  await start()
  interrupted.host = client('100008', 'Host', 'resume', interrupted.host.token)
  const recovered = await interrupted.host.state(s => s.roundId === active.roundId &&
    (s.players[1].ready || s.aiStatus?.state === 'failed'))
  if (!recovered.players[1].ready) assert.equal(recovered.aiStatus.canRetry, true)
  assert.equal((await control('stats')).calls, after.calls + 2)
  interrupted.host.send('leave')

  const a = await enter('100006')
  const b = await enter('100007')
  await add(a.host)
  await add(b.host)
  await control('control', 'ok')
  await control('exhaust')
  a.host.send('next')
  b.host.send('next')
  const parallel = await Promise.all([a.host, b.host].map(async h => {
    const state = await h.state(s => s.phase === 'sorting')
    h.send('submit', state.roundId, { order: state.words })
    return h.state(s => s.players[1].ready || s.aiStatus?.state === 'failed')
  }))
  assert.equal(parallel.filter(s => s.players[1].ready).length, 2)
  assert.equal((await control('stats')).ledger[0].calls, 61)
  assert.equal((await control('stats')).calls, after.calls + 4)
  await control('money')
  const capped = await enter('100017')
  await add(capped.host)
  capped.host.send('next')
  const cappedStart = await capped.host.state(s => s.phase === 'sorting')
  capped.host.send('submit', cappedStart.roundId, { order: cappedStart.words })
  await capped.host.state(s => s.aiStatus?.state === 'failed')
  assert.equal((await control('stats')).calls, after.calls + 4)
  capped.host.send('leave')

  const expiring = await enter('100009')
  const closed = await expiring.host.receive(m => m.type === 'error', 'room expiry')
  assert.match(closed.message, /closed/)
  const expired = client('100009', 'Host', 'resume', expiring.host.token)
  assert.match((await expired.receive(m => m.type === 'error', 'expired session')).message, /not found/)

  // Six unrelated rooms exhaust the shared rolling PIN limit.
  for (let i = 0; i < 6; i++) {
    const { host } = await enter(String(100010 + i))
    for (let j = 0; j < 5; j++) {
      host.send('ai-add', '', { pin: '87654321' })
      await host.notice()
    }
    host.send('leave')
  }
  const fresh = await enter('100016')
  fresh.host.send('ai-add', '', { pin })
  assert.match((await fresh.host.notice()).message, /too many attempts/)
  fresh.host.send('next')
  assert.equal((await fresh.host.state(s => s.phase === 'sorting')).players.length, 1)
  console.log('Mock AI games, round Master, privacy, restart, PIN, invalid responses, retries, late results and shared budget passed.')
} finally {
  for (const socket of sockets) socket.close()
  await worker?.stop()
  await rm(directory, { recursive: true, force: true })
}
