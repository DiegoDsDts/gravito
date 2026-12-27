// Each card occupies two adjacent columns. Deck labels never contain commas.
export type Card = [english: string, italian: string]

export interface Pool {
  theme: string
  poles: [string, string]
  groups: [string[], string[], string[]]
}

export interface Deck {
  pools?: Pool[]
  balancedPools?: Pool[]
  labels?: ReadonlyMap<string, Card>
  words: string[]
  pairs: [string, string][]
}

function rows(csv: string) {
  return csv.trim().split(/\r?\n/).slice(1)
}

export function readDeck(words: string, poles: string) {
  return {
    words: rows(words).map(row => row.split(',') as Card),
    pairs: rows(poles).map(row => {
      const [a, b, c, d] = row.split(',')
      return [[a, b], [c, d]] as [Card, Card]
    }),
  }
}

// Both labels are valid keys because older rooms used Italian for saved orders.
export function indexCards(cards: Card[]) {
  const index = new Map<string, Card>()
  for (const card of cards) {
    index.set(card[0], card)
    index.set(card[1], card)
  }
  return index
}

export function gameDeck(cards: ReturnType<typeof readDeck>, poolCsv: string, bridgeCsv: string): Deck {
  const words = cards.words.map(([english]) => english)
  const wordSet = new Set(words)
  const pairs: [string, string][] = cards.pairs.map(([a, b]) => [a[0], b[0]])
  const parse = (row: string): Pool => {
    const [theme, top, bottom, ...fields] = row.split(',')
    const poles = pairs.find(([a, b]) => a === top && b === bottom)
    if (!theme || !poles || fields.length !== 3)
      throw new Error('Unknown or malformed pool: ' + row)
    const groups = fields.map(field => field.split('|'))
    const all = groups.flat()
    if (groups.some(group => group.length < 3) || new Set(all).size !== all.length ||
        all.some(word => !wordSet.has(word) || poles.includes(word)))
      throw new Error('Invalid words for ' + top + ' / ' + bottom)
    return { poles, theme, groups: [groups[0], groups[1], groups[2]] }
  }
  const pools = rows(poolCsv).map(parse)
  const balancedPools = pools.concat(rows(bridgeCsv).map(parse))
  if (!pools.length || new Set(balancedPools.map(pool => pool.poles)).size !== balancedPools.length)
    throw new Error('Missing or duplicate pools')
  return { labels: indexCards([...cards.words, ...cards.pairs.flat()]), words, pairs, pools, balancedPools }
}
