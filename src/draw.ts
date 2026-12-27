import { defaultDrawMode, type DrawMode } from './protocol'
import type { Deck, Pool } from './deck'

export interface PastDraw {
  poles: [string, string]
  words: string[]
  theme?: string
}

function take<T>(items: T[]): T {
  return items.splice(Math.floor(Math.random() * items.length), 1)[0]
}

function orient([a, b]: [string, string]): [string, string] {
  return Math.random() < 0.5 ? [a, b] : [b, a]
}

function drawFrom(pool: Pool, count: number, used: Set<string>) {
  const groups = pool.groups.map(group => group.filter(word => !used.has(word)))
  const side = count >= 6 ? 2 : 1
  const minimum = [side, 1, side]
  const limit = Math.ceil(count / 2)
  if (groups.some((group, i) => group.length < minimum[i])) return undefined

  // Deal a few anchors, then draw freely from the remaining eligible words.
  const words = groups.flatMap((group, i) =>
    Array.from({ length: minimum[i] }, () => take(group)))
  const sizes = [...minimum]
  let extras = groups.flatMap((group, i) => group.map(word => ({ word, i })))
  while (words.length < count) {
    if (!extras.length) return undefined
    const { word, i } = take(extras)
    words.push(word)
    if (++sizes[i] === limit) extras = extras.filter(option => option.i !== i)
  }
  return words
}

function balancedHand(deck: Deck, pool: Pool, count: number, used: Set<string>) {
  const groups = pool.groups.map(group => group.filter(word => !used.has(word)))
  // Two anchors would all but solve a three-card hand.
  const sides = count === 3 ? [Math.random() < 0.5 ? 0 : 2] : [0, 2]
  const wild = Math.floor(count / 3)
  const middle = count - wild - sides.length
  if (sides.some(i => !groups[i].length) || groups[1].length < middle) return
  const words = sides.map(i => take(groups[i]))
  for (let i = 0; i < middle; i++) words.push(take(groups[1]))
  const free = deck.words.filter(word => !used.has(word) && !pool.poles.includes(word) && !words.includes(word))
  if (free.length < wild) return
  while (words.length < count) words.push(take(free))
  return words
}

export function drawHand(deck: Deck, count: number, history: PastDraw[], mode: DrawMode = defaultDrawMode): PastDraw {
  const pools = mode === 'balanced' ? deck.balancedPools : deck.pools
  if (mode === 'random' || !pools) {
    const poles = orient(take([...deck.pairs]))
    const available = deck.words.filter(word => !poles.includes(word))
    return { poles, words: Array.from({ length: count }, () => take(available)) }
  }

  const recentThemes = new Set(history.slice(-5).map(hand => hand.theme))
  const unused = pools.filter(pool => !history.some(hand =>
    pool.poles.every(pole => hand.poles.includes(pole))))
  const varied = unused.filter(pool => !recentThemes.has(pool.theme))
  const candidates = varied.length ? varied : unused.length ? unused : pools

  // If every eligible pool is depleted, release the oldest words first.
  for (let start = 0; start <= history.length; start++) {
    const used = new Set(history.slice(start).flatMap(hand => hand.words))
    const remaining = [...candidates]
    while (remaining.length) {
      const pool = take(remaining)
      const words = mode === 'balanced'
        ? balancedHand(deck, pool, count, used)
        : drawFrom(pool, count, used)
      if (words) return { poles: orient(pool.poles), theme: pool.theme, words }
    }
  }
  throw new Error('No pool supports this hand size')
}
