import { readDeck } from '../src/deck'
import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { Game } from '../src/engine'
import { isRequest } from '../src/protocol'
import { nextReveals } from '../src/reveal-order'
import { distance, closestPair, pointsFromDistance, rankingFor } from '../src/scoring'

const words = [...'abcdefg']
const deck = { words, pairs: [['A', 'B'] as [string, string]] }

test('Both languages identify the same cards, including shared words and poles', () => {
  const csv = (name: string) => readFileSync('src/data/' + name + '.csv', 'utf8')
  const { words, pairs } = readDeck(csv('words'), csv('poles'))
  assert.equal(words.length, 704)
  assert.equal(pairs.length, 220)
  const labels = new Map<string, string>()
  for (const card of [...words, ...pairs.flat()]) {
    assert.equal(card.length, 2)
    for (const label of card) {
      assert.ok(label && label.trim() === label)
      if (labels.has(label)) assert.equal(labels.get(label), card[0])
      labels.set(label, card[0])
    }
  }
  for (const language of [0, 1]) {
    assert.equal(new Set(words.map(card => card[language])).size, words.length)
    for (const [a, b] of pairs) assert.notEqual(a[language], b[language])
  }
})

test('All 5040 permutations have symmetric distance between 0 and 24', () => {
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

test('Rotation, totals, duplicate submissions and privacy', () => {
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

test('Two players share a score', () => {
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

test('Pole pairs stay together and can flip', t => {
  const pairs: [string, string][] = [['A', 'B'], ['C', 'D']]
  const cases = [
    { draws: [0, 0.1], expected: ['A', 'B'] },
    { draws: [0, 0.9], expected: ['B', 'A'] },
  ]
  let draws: number[] = []
  t.mock.method(Math, 'random', () => draws.shift() ?? 0)
  for (const { draws: inputs, expected } of cases) {
    const game = new Game('Ada', { words, pairs })
    game.join('Leo')
    game.reset()
    draws = [...inputs]
    game.next()
    assert.deepEqual(game.state.poles, expected)
  }
})

test('Closest pair includes non-Masters and excludes ties', () => {
  const master = { id: 'ada', order: words, distance: 0 }
  const guest = { id: 'bruno', order: [...words].reverse(), distance: 24 }
  const otherGuest = { ...guest, id: 'carla' }
  assert.deepEqual(closestPair([master, guest]), { ids: ['ada', 'bruno'], points: 0 })
  assert.deepEqual(closestPair([master, guest, otherGuest]), { ids: ['bruno', 'carla'], points: 24 })
  assert.equal(closestPair([master, guest, otherGuest, { ...guest, id: 'dario' }]), undefined)
})

test('Standings sort tied players alphabetically', () => {
  const game = new Game('Zeno', deck)
  game.join('Bruno')
  const ada = game.join('Àda')
  game.join('Carla')
  game.state.turn = 1
  game.state.phase = 'results'
  for (const player of game.state.players) player.total = player === ada ? 6 : 8
  assert.deepEqual(rankingFor(game.state).map(player => player.name), ['Àda', 'Bruno', 'Carla', 'Zeno'])
})

test('Joining ignores case, surrounding spaces and accents when checking names', () => {
  const game = new Game('Ada', deck)
  assert.throws(() => game.join('  ÀDA '), /Name already taken/)
  assert.equal(game.state.players.length, 1)
})

test('A draw excludes both poles and leaves the shared deck intact', () => {
  const pool = { words: [...words, 'A', 'B'], pairs: deck.pairs }
  const original = structuredClone(pool)
  const game = new Game('Ada', pool)
  game.next()
  assert.deepEqual(game.state.words, words)
  assert.deepEqual(pool, original)
})

test('A saved round keeps its original cards and private orders through a deck change', () => {
  const game = new Game('Ada', deck)
  const guest = game.join('Bruno')
  game.next()
  const { master, roundId } = game.state
  assert.ok(game.submit(master, roundId, words))
  const restored = new Game('', { ...deck, words: [...'hijklmn'] }, structuredClone(game.snapshot()))
  assert.deepEqual(restored.state.words, words)
  assert.ok(restored.submit(guest.id, roundId, [...words].reverse()))
  assert.ok(restored.reveal(master, roundId, 0, 0))
  assert.deepEqual(restored.state.revealed, [{ word: 'a', positions: { [master]: 0, [guest.id]: 6 } }])
  assert.deepEqual(restored.state.results, [])
})

test('Permanent AI provides the reference across rounds and stays out of standings', () => {
  const game = new Game('Ada', deck)
  const guest = game.join('Bruno')
  const bot = game.join('GravitAI')
  bot.ai = true
  assert.equal(game.state.permanentAI, false)
  game.state.permanentAI = true
  for (let turn = 1; turn <= 2; turn++) {
    game.next()
    const { master, players, roundId } = game.state
    assert.equal(master, bot.id)
    for (const p of players)
      assert.ok(game.submit(p.id, roundId, p === guest ? [...words].reverse() : words))
    for (const [step, position] of [0, 6, 1, 5, 2, 4, 3].entries())
      assert.ok(game.reveal(master, roundId, position, step))
    assert.deepEqual(rankingFor(game.state), [{ name: 'Ada', points: 24 * turn }, { name: 'Bruno', points: 0 }])
  }
  game.reset()
  game.remove(bot.id)
  assert.equal(game.state.permanentAI, false)
  assert.ok(!isRequest({ type: 'configure', roundId: '', rounds: 2, cardCount: 7, permanentAI: 'yes' }))
  assert.ok(!isRequest({ type: 'language', language: 'invented' }))
})

test('All card counts support alternating reveals, normalized scores, history and reset', () => {
  for (const [i, max] of [4, 8, 12, 18, 24, 32, 40].entries()) {
    const cardCount = i + 3
    assert.ok(isRequest({ type: 'configure', roundId: '', rounds: 1, cardCount }))
    const game = new Game('Ada', { ...deck, words: [...'abcdefghi'] })
    game.join('Leo')
    game.state.cardCount = cardCount
    for (const reverse of [false, true]) {
      game.next()
      const { players, master, roundId, words } = game.state
      assert.equal(words.length, cardCount)
      assert.equal(distance(words, [...words].reverse()), max)
      assert.ok(!game.submit(master, roundId, words.slice(1)))
      for (const p of players)
        assert.ok(game.submit(p.id, roundId, reverse && p.id !== master ? [...words].reverse() : words))
      const remaining = words.map((_, j) => j)
      for (let step = 0; remaining.length; step++) {
        const position = step % 2 ? remaining.pop()! : remaining.shift()!
        assert.deepEqual(nextReveals(game.state), [position])
        assert.ok(game.reveal(master, roundId, position, step))
      }
      assert.equal(game.state.phase, 'results')
      assert.equal(rankingFor(game.state)[0].points, max)
    }
    assert.deepEqual(game.state.roundScores, [max, 0])
    game.reset()
    assert.deepEqual(game.state.roundScores, [])
    assert.equal(game.state.cardCount, cardCount)
  }
  for (const cardCount of [2, 10, 4.5, '7', null])
    assert.ok(!isRequest({ type: 'configure', roundId: '', rounds: 1, cardCount }))
})
