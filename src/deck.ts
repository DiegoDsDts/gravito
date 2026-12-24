import type { Deck } from './engine'

// Each card occupies two adjacent columns. Deck labels never contain commas.
export type Card = [english: string, italian: string]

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

export function gameDeck(cards: ReturnType<typeof readDeck>): Deck {
  return {
    words: cards.words.map(([english]) => english),
    pairs: cards.pairs.map(([a, b]) => [a[0], b[0]]),
  }
}
