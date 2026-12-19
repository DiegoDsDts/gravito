import words from './carte_parola.csv?raw'
import poles from './carte_poli_v2.csv?raw'

// I mazzi forniti hanno campi semplici senza virgole interne.
const rows = (csv: string) => csv.trim().split(/\r?\n/).slice(1)
export const deck = {
  words: rows(words),
  pairs: rows(poles).map(row => row.split(',') as [string, string])
}
