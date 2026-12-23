import words from '../src/data/carte_parola.csv'
import poles from '../src/data/carte_poli_v2.csv'

// The deck files have no quoted commas.
const rows = (csv: string) => csv.trim().split(/\r?\n/).slice(1)
export const deck = {
  words: rows(words),
  pairs: rows(poles).map(row => row.split(',') as [string, string])
}
