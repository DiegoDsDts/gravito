import words from './data/words.csv?raw'
import poles from './data/poles.csv?raw'
import { readDeck, type Card } from './deck'
import { language } from './i18n'

// Older rooms use Italian labels. Keep their orders and drafts valid as well.
function indexCards() {
  const deck = readDeck(words, poles)
  const index = new Map<string, Card>()
  for (const card of [...deck.words, ...deck.pairs.flat()]) {
    index.set(card[0], card)
    index.set(card[1], card)
  }
  return index
}

const cards = indexCards()

export function cardLabel(key: string) {
  return cards.get(key)?.[language === 'en' ? 0 : 1] ?? key
}
