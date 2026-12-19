import { validName, type State, type Player } from './protocol'
import { nextReveals } from './reveal-order'

export interface Deck {
  words: string[]
  pairs: [string, string][]
}

export function distance(order: string[], reference: string[]) {
  return order.reduce((sum, word, i) => sum + Math.abs(i - reference.indexOf(word)), 0)
}

function player(name: string): Player {
  return { id: crypto.randomUUID(), name: name.trim(), total: 0, online: true, ready: false }
}

function lobby(players: Player[], rounds: number, randomPoles = false): State {
  return { players, rounds, randomPoles, turn: 0, phase: 'lobby', master: '', roundId: '',
    poles: ['', ''], words: [], results: [] }
}

export interface GameSnapshot {
  state: State
  orders: [string, string[]][]
}

export class Game {
  state: State
  private orders: Map<string, string[]>

  constructor(name: string, private deck: Deck, saved?: GameSnapshot) {
    this.state = saved?.state ?? lobby([player(name)], 5)
    this.orders = new Map(saved?.orders)
  }

  snapshot(): GameSnapshot {
    return { state: this.state, orders: [...this.orders] }
  }

  join(name: string) {
    const { phase, players } = this.state
    if (phase !== 'lobby') throw new Error('Partita già iniziata. Aspetta la prossima.')
    if (!validName(name)) throw new Error('Nome non valido.')
    if (players.some(p => !p.name.localeCompare(name.trim(), 'it', { sensitivity: 'base' })))
      throw new Error('Nome già in uso. Scegline un altro.')
    const p = player(name)
    players.push(p)
    return p
  }

  remove(id: string) {
    if (this.state.phase === 'lobby' && id !== this.state.players[0].id)
      this.state.players = this.state.players.filter(p => p.id !== id)
  }

  reset() {
    this.orders.clear()
    this.state = lobby(this.state.players.filter(p => p.online).map(p =>
      ({ ...p, total: 0, ready: false })), this.state.rounds, this.state.randomPoles)
  }

  next() {
    const s = this.state
    if ((s.phase !== 'lobby' && s.phase !== 'results') || s.turn >= s.rounds ||
      s.players.some(p => !p.online)) return
    const poles = this.drawPoles()
    const pool = this.deck.words.filter(word => !poles.includes(word))
    const words = Array.from({ length: 7 }, () => pool.splice(Math.floor(Math.random() * pool.length), 1)[0])
    words.sort((a, b) => a.localeCompare(b, 'it'))
    this.orders.clear()
    s.players.forEach(p => p.ready = false)
    this.state = { ...s, phase: 'sorting', turn: s.turn + 1, roundId: crypto.randomUUID(),
      master: s.players[s.turn % s.players.length].id, poles, words, revealed: [], results: [] }
  }

  private drawPoles(): [string, string] {
    if (this.state.randomPoles) {
      const pool = [...new Set(this.deck.pairs.flat())]
      const [top] = pool.splice(Math.floor(Math.random() * pool.length), 1)
      return [top, pool[Math.floor(Math.random() * pool.length)]]
    }

    const [a, b] = this.deck.pairs[Math.floor(Math.random() * this.deck.pairs.length)]
    return Math.random() < 0.5 ? [a, b] : [b, a]
  }

  submit(id: string, roundId: string, order: string[]) {
    const s = this.state
    const p = s.players.find(p => p.id === id)
    if (!p?.online || p.ready || s.phase !== 'sorting' || s.roundId !== roundId ||
        order.length !== 7 || !s.words.every(word => order.includes(word))) return
    this.orders.set(id, [...order])
    p.ready = true
    if (!s.players.every(p => p.ready)) return
    if (s.players.length === 1) {
      s.phase = 'results'
      return
    }

    s.phase = 'revealing'
  }

  reveal(id: string, roundId: string, position: number, step: number): boolean {
    const s = this.state
    if (s.phase !== 'revealing' || s.master !== id || s.roundId !== roundId ||
        !s.players.some(p => p.id === id && p.online) || step !== (s.revealed?.length ?? 0) ||
        !nextReveals(s).includes(position)) return false

    const reference = this.orders.get(id)!
    const word = reference[position]
    const positions = Object.fromEntries(s.players.map(p => [p.id, this.orders.get(p.id)!.indexOf(word)]))
    const revealed = s.revealed ??= []
    revealed.push({ word, positions })
    if (revealed.length === reference.length) this.finishRound(reference)
    return true
  }

  private finishRound(reference: string[]) {
    const s = this.state
    const results = s.players.map(({ id }) => {
      const order = this.orders.get(id)!
      return { id, order, distance: distance(order, reference) }
    })
    results.find(r => r.id === s.master)!.distance =
      Math.min(...results.filter(r => r.id !== s.master).map(r => r.distance))
    s.players.forEach((p, i) => p.total += results[i].distance)
    s.results = results
    s.phase = 'results'
  }
}
