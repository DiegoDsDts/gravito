import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import test from 'node:test'
import { gameDeck, readDeck } from '../src/deck'
import { drawHand } from '../src/draw'
import { Game } from '../src/engine'
import { minCards, maxCards } from '../src/protocol'

const csv = (name: string) => readFileSync('src/data/' + name + '.csv', 'utf8')
const deck = gameDeck(readDeck(csv('words'), csv('poles')), csv('pools'), csv('bridges'))

test('Every active pair supports every hand size and the pools cover the word deck', () => {
  const pools = deck.pools!
  assert.equal(pools.length, 120)
  assert.deepEqual(new Set(pools.flatMap(pool => pool.groups.flat())), new Set(deck.words))
  for (const pool of pools) {
    assert.ok(pool.groups.flat().length >= 21)
    for (let count = minCards; count <= maxCards; count++) {
      const { words, poles } = drawHand({ ...deck, pools: [pool] }, count, [], 'close')
      assert.deepEqual(new Set(poles), new Set(pool.poles))
      assert.equal(new Set(words).size, count)
      assert.ok(words.every(word => !poles.includes(word)))
      const sizes = pool.groups.map(group => words.filter(word => group.includes(word)).length)
      assert.equal(sizes.reduce((a, b) => a + b), count)
      assert.ok(sizes[0] >= (count >= 6 ? 2 : 1))
      assert.ok(sizes[1] >= 1)
      assert.ok(sizes[2] >= (count >= 6 ? 2 : 1))
      assert.ok(Math.max(...sizes) <= Math.ceil(count / 2))
    }
  }
})

test('Private draw history survives a restart and prevents repeats across rematches', t => {
  t.mock.method(Math, 'random', () => 0)
  let game = new Game('Ada', deck)
  const words = new Set<string>()
  const pairs = new Set<string>()
  const themes: string[] = []
  for (let i = 0; i < 30; i++) {
    if (i && i % 5 === 0) game.reset()
    game.next()
    const { state } = game
    const key = [...state.poles].sort().join('|')
    assert.ok(!pairs.has(key))
    pairs.add(key)
    const theme = game.snapshot().history!.at(-1)!.theme!
    assert.ok(!themes.slice(-5).includes(theme))
    themes.push(theme)
    for (const word of state.words) {
      assert.ok(!words.has(word))
      words.add(word)
    }
    assert.ok(!('history' in state))
    assert.ok(!('theme' in state))
    assert.ok(game.submit(state.master, state.roundId, state.words))
    game = new Game('', deck, structuredClone(game.snapshot()))
  }
})

test('An exhausted pool releases older cards before recent ones', () => {
  const pool = deck.pools![0]
  const history = [
    { poles: pool.poles, words: pool.groups.map(group => group[0]) },
    { poles: pool.poles, words: pool.groups.flatMap(group => group.slice(1)) },
  ]
  const hand = drawHand({ ...deck, pools: [pool] }, 3, history, 'close')
  assert.deepEqual(new Set(hand.words), new Set(history[0].words))
})

test('Balanced is the default and every pair supports every hand size', () => {
  assert.equal(new Game('Ada', deck).state.drawMode, 'balanced')
  assert.equal(deck.balancedPools!.length, 240)
  for (const pool of deck.balancedPools!) {
    for (let count = minCards; count <= maxCards; count++) {
      const { words, poles } = drawHand({ ...deck, balancedPools: [pool] }, count, [])
      assert.deepEqual(new Set(poles), new Set(pool.poles))
      assert.equal(new Set(words).size, count)
      assert.ok(words.every(word => deck.words.includes(word) && !poles.includes(word)))
      const sizes = pool.groups.map(group => words.filter(word => group.includes(word)).length)
      if (count === 3) assert.ok(sizes[0] || sizes[2])
      else assert.ok(sizes[0] && sizes[2])
      assert.ok(sizes[1] >= [1, 1, 2, 2, 3, 4, 4][count - 3])
    }
  }
})

test('Random ignores history and can reach every pair and words outside its pool', t => {
  t.mock.method(Math, 'random', () => 0)
  assert.equal(deck.pairs.length, 400)
  for (const poles of deck.pairs) {
    const words = deck.words.filter(word => !poles.includes(word)).slice(0, 7)
    const hand = drawHand({ ...deck, pairs: [poles] }, 7, [{ poles, words }], 'random')
    assert.deepEqual(hand.poles, poles)
    assert.deepEqual(hand.words, words)
  }
})

test('A rematch keeps the selected draw mode, including after restore', () => {
  const game = new Game('Ada', deck)
  game.state.drawMode = 'random'
  game.next()
  const restored = new Game('', deck, structuredClone(game.snapshot()))
  restored.reset()
  assert.equal(restored.state.drawMode, 'random')
})
