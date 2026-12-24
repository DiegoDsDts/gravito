import words from '../src/data/words.csv'
import poles from '../src/data/poles.csv'
import { readDeck } from '../src/deck'
import type { Deck } from '../src/engine'

// Use a single canonical label for room state, regardless of each client's language.
const cards = readDeck(words, poles)
export const deck: Deck = {
  words: cards.words.map(([english]) => english),
  pairs: cards.pairs.map(([a, b]) => [a[0], b[0]]),
}
