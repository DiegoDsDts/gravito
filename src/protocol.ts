export interface Player {
  id: string
  name: string
  online: boolean
  // Sum of distances in completed turns, also used in saved rooms.
  total: number
  ready: boolean
}

export interface Result {
  id: string
  order: string[]
  distance: number
}

export interface RevealedWord {
  word: string
  positions: Record<string, number>
}

export interface State {
  players: Player[]
  rounds: number
  randomPoles?: boolean
  turn: number
  phase: 'lobby' | 'sorting' | 'revealing' | 'results'
  master: string
  poles: [string, string]
  words: string[]
  revealed?: RevealedWord[]
  results: Result[]
  summaryShown?: boolean
  roundId: string
}

export type Request =
  | { type: 'join', name: string, token: string }
  | { type: 'submit', roundId: string, order: string[] }
  | { type: 'reveal', roundId: string, position: number, step: number }
  | { type: 'leave' }
  | { type: 'ping' }

export type Reply =
  | { type: 'state', me: string, state: State }
  | { type: 'error', message: string }
  | { type: 'pong' }

export function validName(name: unknown): name is string {
  return typeof name === 'string' && name.trim().length > 0 && name.length <= 18 && !/[\x00-\x1f]/.test(name)
}

export function isRequest(data: unknown): data is Request {
  if (!data || typeof data !== 'object' || !('type' in data)) return false
  const msg = data as Request
  switch (msg.type) {
    case 'join': return validName(msg.name) && typeof msg.token === 'string' && /^[a-f0-9-]{36}$/.test(msg.token)
    case 'submit': return typeof msg.roundId === 'string' && Array.isArray(msg.order) &&
      msg.order.length === 7 && msg.order.every(word => typeof word === 'string')
    case 'reveal': return typeof msg.roundId === 'string' &&
      Number.isInteger(msg.position) && msg.position >= 0 && msg.position < 7 &&
      Number.isInteger(msg.step) && msg.step >= 0 && msg.step < 7
    case 'ping': case 'leave': return true
    default: return false
  }
}
