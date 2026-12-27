import bridges from './data/bridges.csv?raw'
import pools from './data/pools.csv?raw'
import words from './data/words.csv?raw'
import poles from './data/poles.csv?raw'
import { gameDeck, indexCards, readDeck, type Card } from './deck'
import { language } from './i18n'

export const practiceDeck = gameDeck(readDeck(words, poles), pools, bridges)
let roundCards = indexCards([])

export function setRoundCards(cards: Card[] = []) {
  roundCards = indexCards(cards)
}

export function cardLabel(key: string) {
  const card = roundCards.get(key) ?? practiceDeck.labels?.get(key)
  return card?.[language === 'en' ? 0 : 1] ?? key
}
