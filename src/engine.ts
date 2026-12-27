import { drawHand, type PastDraw } from './draw'
import type { Deck } from './deck'
export type { Deck } from './deck'
import { defaultDrawMode, defaultCardCount, validName, type State, type Player } from './protocol'
import { nextReveals } from './reveal-order'
import { compareNames, distance, pointsFromDistance } from './scoring'

const comparePlayerNames = new Intl.Collator('en', { sensitivity: 'base' }).compare

export function samePlayerName(a: string, b: string) {
  return comparePlayerNames(a.trim(), b.trim()) === 0
}

function player(name: string): Player {
  return { id: crypto.randomUUID(), name: name.trim(), total: 0, online: true, ready: false }
}

function lobby(players: Player[], rounds: number, cardCount = defaultCardCount, drawMode = defaultDrawMode): State {
  return { players, rounds, cardCount, drawMode, roundScores: [], permanentAI: false, turn: 0, phase: 'lobby', master: '', roundId: '',
    poles: ['', ''], words: [], results: [] }
}

export interface GameSnapshot {
  history?: PastDraw[]
  state: State
  orders: [string, string[]][]
}

export class Game {
  state: State
  private history: PastDraw[]
  private orders: Map<string, string[]>

  constructor(name: string, private deck: Deck, saved?: GameSnapshot) {
    this.state = saved?.state ?? lobby([player(name)], 5)
    // Keep the previous draw rules for games already in progress.
    this.state.drawMode ??= saved && this.state.phase !== 'lobby' ? 'close' : defaultDrawMode
    this.state.cardCount ??= defaultCardCount
    this.state.roundScores ??= []
    this.orders = new Map(saved?.orders)
    this.history = saved?.history ?? []
    if (!saved?.history && this.state.words.length)
      this.history.push({ poles: this.state.poles, words: this.state.words })
    if (saved && !this.state.cardLabels) this.setCardLabels()
  }

  // Keep the translations with the round even if a later deployment changes the deck.
  private setCardLabels() {
    const labels = this.deck.labels
    if (!labels || this.state.phase === 'lobby') return
    this.state.cardLabels = [...this.state.poles, ...this.state.words].flatMap(key => {
      const card = labels.get(key)
      return card ? [card] : []
    })
  }

  snapshot(): GameSnapshot {
    return { state: this.state, orders: [...this.orders], history: this.history }
  }

  join(name: string) {
    const { phase, players } = this.state
    if (phase !== 'lobby') throw new Error('The game has already started. Wait for the next one.')
    if (!validName(name)) throw new Error('Invalid name.')
    if (players.some(p => samePlayerName(p.name, name)))
      throw new Error('Name already taken. Choose another.')
    const p = player(name)
    players.push(p)
    return p
  }

  remove(id: string) {
    if (this.state.phase === 'lobby' && id !== this.state.players[0].id) {
      if (this.state.players.some(p => p.id === id && p.ai)) this.state.permanentAI = false
      this.state.players = this.state.players.filter(p => p.id !== id)
    }
  }

  reset() {
    this.orders.clear()
    const permanentAI = this.state.permanentAI
    this.state = lobby(this.state.players.filter(p => p.online).map(p =>
      ({ ...p, total: 0, ready: false })), this.state.rounds, this.state.cardCount, this.state.drawMode)
    this.state.permanentAI = !!permanentAI && this.state.players.some(p => p.ai)
  }

  next() {
    const s = this.state
    if ((s.phase !== 'lobby' && s.phase !== 'results') || s.turn >= s.rounds ||
      s.players.some(p => !p.online)) return
    const hand = drawHand(this.deck, s.cardCount, this.history, s.drawMode)
    // Keep a rolling window across rematches in this room, never in the public state.
    this.history = [...this.history.slice(-29), hand]
    const { poles, words } = hand
    words.sort(compareNames)
    this.orders.clear()
    s.players.forEach(p => p.ready = false)
    const master = s.permanentAI ? s.players.find(p => p.ai)! : s.players[s.turn % s.players.length]
    this.state = { ...s, phase: 'sorting', turn: s.turn + 1, roundId: crypto.randomUUID(),
      master: master.id, poles, words, revealed: [], results: [], summaryShown: false }
    this.setCardLabels()
  }

  submit(id: string, roundId: string, order: string[]) {
    const s = this.state
    const p = s.players.find(p => p.id === id)
    if (!p?.online || p.ready || s.phase !== 'sorting' || s.roundId !== roundId ||
        order.length !== s.words.length || !s.words.every(word => order.includes(word))) return false
    this.orders.set(id, [...order])
    p.ready = true
    if (!s.players.every(p => p.ready)) return true
    if (s.players.length === 1) {
      s.summaryShown = true
      s.phase = 'results'
    } else s.phase = 'revealing'
    return true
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
    const master = results.find(r => r.id === s.master)!
    if (!s.permanentAI) master.distance = results.reduce((best, result) =>
      result === master ? best : Math.min(best, result.distance), Infinity)
    s.players.forEach((p, i) => p.total += results[i].distance)
    if (s.players.length === 2) {
      const other = results.find(r => r !== master)!
      s.roundScores.push(pointsFromDistance(other.distance, 1, s.cardCount))
    }
    s.results = results
    s.phase = 'results'
  }
}
