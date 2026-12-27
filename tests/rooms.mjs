import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { unstable_dev } from 'wrangler'

const published = process.env.GRAVITO_TEST_URL
if (published && !/^https:\/\/gravito\.[a-z0-9-]+\.workers\.dev\/?$/.test(published))
  throw new Error('Expected the HTTPS origin of the gravito Worker.')
const directory = published ? undefined : await mkdtemp(path.join(os.tmpdir(), 'gravito-rooms-'))
const sockets = []
let worker
let base

async function start() {
  if (!published) {
    worker = await unstable_dev('worker/index.ts', {
      config: 'wrangler.jsonc', ip: '127.0.0.1', port: 0, persist: true, persistTo: directory,
      experimental: { disableExperimentalWarning: true },
    })
  }
  base = new URL(published || `http://127.0.0.1:${worker.port}/`)
}

function client(code, name, mode, token = crypto.randomUUID()) {
  const url = new URL(`/api/rooms/${code}`, base)
  url.protocol = base.protocol === 'https:' ? 'wss:' : 'ws:'
  url.search = new URLSearchParams({ name, mode }).toString()
  const socket = new WebSocket(url, { headers: { Origin: base.origin }, protocols: [token] })
  sockets.push(socket)
  const frames = []
  socket.addEventListener('message', ({ data }) => frames.push(JSON.parse(data)))
  return {
    token,
    closed: new Promise(resolve => socket.addEventListener('close', event => resolve(event.code))),
    send: message => socket.send(JSON.stringify(message)),
    close: () => socket.close(),
    async receive(predicate, label) {
      const until = Date.now() + 8000
      while (Date.now() < until) {
        const index = frames.findIndex(predicate)
        if (index >= 0) return frames.splice(0, index + 1).at(-1)
        await delay(25)
      }
      assert.fail(`Missing response: ${label}`)
    },
  }
}

const state = (client, condition = () => true) =>
  client.receive(frame => frame.type === 'state' && condition(frame.state), 'room state')
const error = client => client.receive(frame => frame.type === 'error', 'room error')
const roomCode = () => String(crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000).padStart(6, '0')

try {
  await start()
  const code = roomCode()
  let host = client(code, 'Host', 'create')
  const hostId = (await state(host)).me
  let guest = client(code, 'Guest', 'join')
  const guestId = (await state(guest)).me
  await state(host, s => s.players.length === 2)

  let otherCode = roomCode()
  while (otherCode === code) otherCode = roomCode()
  const other = client(otherCode, 'Other', 'create')
  assert.deepEqual((await state(other)).state.players.map(p => p.name), ['Other'])
  assert.match((await error(client(code, 'Host', 'resume'))).message, /Session no longer available/)
  assert.equal((await error(client(code, 'Other', 'create'))).collision, true)

  guest.send({ type: 'next', roundId: '' })
  await guest.receive(m => m.type === 'notice', 'guest host-command rejection')
  host.send({ type: 'configure', roundId: '', rounds: 0, cardCount: 7 })
  await host.receive(m => m.type === 'notice', 'malformed settings rejection')
  const config = { type: 'configure', roundId: '', rounds: 1, cardCount: 7 }
  guest.send({ ...config, drawMode: 'random' })
  await guest.receive(m => m.type === 'notice', 'guest draw change rejected')
  host.send({ ...config, drawMode: 'invalid' })
  await host.receive(m => m.type === 'notice', 'unknown draw rejected')
  host.send({ ...config, drawMode: 'close' })
  await state(guest, s => s.rounds === 1 && s.cardCount === 7 && s.drawMode === 'close')
  host.send({ type: 'next', roundId: '' })
  const { roundId, words } = (await state(host, s => s.phase === 'sorting')).state

  host.send({ type: 'submit', roundId, order: words })
  const submitted = await state(host, s => s.players[0].ready)
  assert.deepEqual(submitted.state.results, [])
  assert.equal(JSON.stringify(submitted).includes('"order"'), false)
  host.close()
  const hidden = await state(guest, s => !s.players[0].online)
  assert.equal(hidden.state.players[0].ready, false)
  guest.send({ type: 'submit', roundId, order: [...words].reverse() })
  const revealing = await state(guest, s => s.phase === 'revealing')
  assert.deepEqual(revealing.state.revealed, [])
  assert.deepEqual(revealing.state.results, [])

  if (worker) {
    await worker.stop()
    worker = undefined
    await start()
    guest = client(code, 'Guest', 'resume', guest.token)
    const recovered = await state(guest, s => s.phase === 'revealing')
    assert.equal(recovered.me, guestId)
    assert.equal(recovered.state.players[0].online, false)
  }

  host = client(code, 'Host', 'resume', host.token)
  const recovered = await state(host, s => s.phase === 'revealing')
  assert.equal(recovered.me, hostId)
  assert.equal(recovered.state.drawMode, 'close')
  assert.equal(recovered.state.roundId, roundId)
  assert.deepEqual(recovered.state.players.map(p => [p.id, p.ready, p.online]), [
    [hostId, true, true], [guestId, true, true],
  ])
  guest.send({ type: 'reveal', roundId, position: 0, step: 0 })
  host.send({ type: 'reveal', roundId, position: 1, step: 0 })
  host.send({ type: 'reveal', roundId, position: 0, step: 0 })
  const first = await state(host, s => s.revealed?.length === 1)
  assert.equal(first.state.revealed[0].word, words[0])
  for (const [step, position] of [6, 1, 5, 2, 4, 3].entries()) {
    host.send({ type: 'reveal', roundId, position, step: step + 1 })
    await state(host, s => s.revealed?.length === step + 2)
  }
  const results = (await state(guest, s => s.phase === 'results')).state
  assert.deepEqual(results.results.map(result => result.distance), [24, 24])
  assert.deepEqual(results.players.map(player => player.total), [24, 24])
  host.send({ type: 'summary', roundId })
  await state(guest, s => s.summaryShown)
  host.send({ type: 'leave' })
  await error(guest)
  assert.match((await error(client(code, 'Guest', 'join'))).message, /Room not found/)

  if (!published) {
    const observer = client(otherCode, 'Other', 'resume', other.token)
    await state(observer)
    const spammer = client(otherCode, 'Spam', 'join')
    await state(spammer)
    for (let i = 0; i < 41; i++) spammer.send({ type: 'invalid' })
    assert.equal(await Promise.race([spammer.closed, delay(3000)]), 1008)
    await state(observer, s => s.players.some(p => p.name === 'Spam' && !p.online))
  } else {
    other.send({ type: 'leave' })
    await error(other)
  }
  console.log(`Multiplayer, room isolation, validation, private orders, scores and reconnect passed (${published ? 'public WSS' : 'local workerd with restart'}).`)
} finally {
  for (const socket of sockets) socket.close()
  await worker?.stop()
  if (directory) await rm(directory, { recursive: true, force: true })
}
