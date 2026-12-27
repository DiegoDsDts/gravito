import bridges from '../src/data/bridges.csv'
import pools from '../src/data/pools.csv'
import words from '../src/data/words.csv'
import poles from '../src/data/poles.csv'
import { gameDeck, readDeck } from '../src/deck'

export const deck = gameDeck(readDeck(words, poles), pools, bridges)
