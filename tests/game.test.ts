import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { Game } from '../src/engine'
import { isRequest } from '../src/protocol'
import { nextReveals } from '../src/reveal-order'
import { distance, closestPair, pointsFromDistance, rankingFor } from '../src/scoring'

const words = [...'abcdefg']
const deck = { words, pairs: [['A', 'B'] as [string, string]] }

test('I mazzi contengono parole distinte e coppie valide', () => {
  function rows(file: string) {
    return readFileSync('src/data/' + file + '.csv', 'utf8').trim().split(/\r?\n/).slice(1)
  }
  const cards = rows('carte_parola')
  assert.ok(cards.length >= 9) // Sette carte disponibili anche escludendo entrambi i poli.
  assert.equal(new Set(cards).size, cards.length)
  assert.ok(cards.every(w => w && !w.includes(',')))
  const poles = rows('carte_poli_v2')
  assert.ok(poles.length > 0)
  for (const pair of poles) {
    const [a, b, ...rest] = pair.split(',')
    assert.ok(a && b && a !== b && rest.length === 0)
  }
})

test('Tutte le 5040 permutazioni hanno Distanza simmetrica fra 0 e 24', () => {
  const scores: number[] = []
  function visit(prefix: string[], rest: string[]) {
    if (!rest.length) {
      const d = distance(words, prefix)
      assert.equal(d, distance(prefix, words))
      scores.push(d)
    }
    rest.forEach(w => visit([...prefix, w], rest.filter(other => other !== w)))
  }
  visit([], words)
  assert.equal(scores.length, 5040)
  assert.equal(scores.filter(s => !s).length, 1)
  assert.equal(Math.max(...scores), 24)
  assert.equal(pointsFromDistance(distance(words, [...words].reverse())), 0)
  assert.equal(pointsFromDistance(distance(words, words)), 24)
})

test('Rotazione, totale, conferme duplicate e riservatezza', () => {
  const game = new Game('Ada', deck)
  game.join('Leo')
  game.join('Eva')
  const players = game.state.players
  for (let turn = 0; turn < 5; turn++) {
    game.next()
    const state = game.state
    assert.deepEqual(state.words, words)
    assert.equal(state.master, players[turn % 3].id)
    const [a,b,c] = [0,1,2].map(n => players[(n + turn) % 3].id)
    game.submit(a, state.roundId, [...words].reverse())
    game.submit(a, state.roundId, words)
    game.submit(b, 'stale', words)
    game.submit(b, state.roundId, [...'abcdefa'])
    assert.equal(players.filter(p => p.ready).length, 1)
    assert.equal(JSON.stringify(state).includes(JSON.stringify([...words].reverse())), false)
    game.submit(b, state.roundId, words)
    assert.deepEqual(state.results, [])
    game.submit(c, state.roundId, [...'gfedcab'])
    assert.equal(state.phase, 'revealing')
    assert.deepEqual(nextReveals(state), [0])
    assert.equal(game.reveal(a, state.roundId, 6, 0), false)
    assert.equal(game.reveal(b, state.roundId, 0, 0), false)
    assert.equal(game.reveal(a, 'stale', 0, 0), false)
    assert.equal(game.reveal(a, state.roundId, 1, 0), false)
    game.next()
    assert.equal(game.state.roundId, state.roundId)
    const sequence = [0,6,1,5,2,4,3]
    for (const [step, position] of sequence.entries()) {
      if (step) {
        assert.deepEqual(nextReveals(state), [position])
        assert.equal(game.reveal(a, state.roundId, position, step - 1), false)
      }
      assert.equal(state.results.length, 0)
      assert.equal(rankingFor(state).reduce((sum, player) => sum + player.points, 0), 44 * turn)
      assert.equal(game.reveal(a, state.roundId, position, step), true)
      assert.equal(state.revealed?.length, step + 1)
      assert.equal(state.revealed?.[step].positions[a], position)
      assert.equal(state.revealed?.[step].positions[b], 6 - position)
      assert.equal(state.revealed?.[step].word, words[6 - position])
    }
    assert.equal(state.phase, 'results')
    assert.equal(game.reveal(a, state.roundId, 3, 6), false)
    assert.deepEqual([a,b,c].map(id => state.results.find(r => r.id === id)?.distance), [2,24,2])
    game.submit(c, state.roundId, words)
    assert.equal(players.reduce((sum,p) => sum + pointsFromDistance(p.total, turn + 1), 0), 44 * (turn + 1))
  }
  game.reset()
  assert.ok(game.state.players.every(p => !p.total))
})

test('Due giocatori condividono il punteggio', () => {
  const game = new Game('A', deck)
  game.join('B')
  game.next()
  game.state.players.forEach((p,i) => game.submit(p.id, game.state.roundId, i ? [...words].reverse() : words))
  const { master, roundId } = game.state
  for (const [step, position] of [0,6,1,5,2,4,3].entries()) game.reveal(master, roundId, position, step)
  assert.deepEqual(game.state.players.map(p => pointsFromDistance(p.total)), [0,0])
  assert.throws(() => game.join('C'))
  assert.ok(!isRequest({ type:'next' }))
})

test('Le coppie classiche possono invertirsi e i poli casuali possono provenire da coppie diverse', t => {
  const pairs: [string, string][] = [['A', 'B'], ['C', 'D']]
  const cases = [
    { randomPoles: false, draws: [0, 0.1], expected: ['A', 'B'] },
    { randomPoles: false, draws: [0, 0.9], expected: ['B', 'A'] },
    { randomPoles: true, draws: [0, 0.6], expected: ['A', 'C'] },
    { randomPoles: true, draws: [0.6, 0], expected: ['C', 'A'] }
  ]
  let draws: number[] = []
  t.mock.method(Math, 'random', () => draws.shift() ?? 0)
  for (const { randomPoles, draws: inputs, expected } of cases) {
    const game = new Game('Ada', { words, pairs })
    game.join('Leo')
    game.state.randomPoles = randomPoles
    game.reset()
    draws = [...inputs]
    game.next()
    assert.deepEqual(game.state.poles, expected)
  }
})

test('L’affinità confronta anche le coppie senza Master e non sceglie in caso di parità', () => {
  const master = { id: 'ada', order: words, distance: 0 }
  const guest = { id: 'bruno', order: [...words].reverse(), distance: 24 }
  const otherGuest = { ...guest, id: 'carla' }
  assert.deepEqual(closestPair([master, guest]), { ids: ['ada', 'bruno'], points: 0 })
  assert.deepEqual(closestPair([master, guest, otherGuest]), { ids: ['bruno', 'carla'], points: 24 })
  assert.equal(closestPair([master, guest, otherGuest, { ...guest, id: 'dario' }]), undefined)
})

test('La classifica ordina alfabeticamente i giocatori a pari punti', () => {
  const game = new Game('Zeno', deck)
  game.join('Bruno')
  const ada = game.join('Àda')
  game.join('Carla')
  game.state.turn = 1
  game.state.phase = 'results'
  for (const player of game.state.players) player.total = player === ada ? 6 : 8
  assert.deepEqual(rankingFor(game.state).map(player => player.name), ['Àda', 'Bruno', 'Carla', 'Zeno'])
})
