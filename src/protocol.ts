export const languageNames = { en: 'English', it: 'Italian' }
export type Language = keyof typeof languageNames
export type Explanations = Partial<Record<Language, string>>
export function validLanguage(code: unknown): code is Language {
  return typeof code === 'string' && Object.hasOwn(languageNames, code)
}

export const drawModes = ['random', 'balanced', 'close'] as const
export type DrawMode = typeof drawModes[number]
export const defaultDrawMode: DrawMode = 'balanced'

export const defaultCardCount = 7
export const minCards = 3
export const maxCards = 9
export function validCardCount(count: number) {
  return Number.isInteger(count) && count >= minCards && count <= maxCards
}

export interface Player {
  id: string
  name: string
  online: boolean
  ai?: true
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
  explanations?: Explanations
}

export interface State {
  cardLabels?: [english: string, italian: string][]
  players: Player[]
  aiAvailable?: boolean
  aiStatus?: { state: 'failed', canRetry: boolean, message: string }
  rounds: number
  permanentAI?: boolean
  cardCount: number
  drawMode?: DrawMode
  roundScores: number[]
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
  | { type: 'submit', roundId: string, order: string[] }
  | { type: 'reveal', roundId: string, position: number, step: number }
  | { type: 'language', language: Language }
  | { type: 'leave' }
  | { type: 'ai-add', roundId: string, pin: string }
  | { type: 'ai-remove' | 'ai-retry' | 'ai-abandon', roundId: string }
  | { type: 'configure', roundId: string, rounds: number, cardCount: number, drawMode?: DrawMode, permanentAI?: boolean }
  | { type: 'next' | 'reset' | 'summary', roundId: string }
  | { type: 'remove', roundId: string, id: string }

export type Reply =
  | { type: 'state', me: string, state: State }
  | { type: 'error', message: string, collision?: boolean }
  | { type: 'notice', message: string, pinRejected?: boolean }

export function validName(name: unknown): name is string {
  return typeof name === 'string' && name.trim().length > 0 && name.length <= 18 && !/[\x00-\x1f]/.test(name)
}

export function validAIPin(pin: unknown): pin is string {
  return typeof pin === 'string' && pin.length === 8 && !/[^0-9]/.test(pin)
}

export function isRequest(data: unknown): data is Request {
  if (!data || typeof data !== 'object' || !('type' in data)) return false
  const msg = data as Request
  switch (msg.type) {
    case 'submit': return typeof msg.roundId === 'string' && Array.isArray(msg.order) &&
      validCardCount(msg.order.length) && msg.order.every(word => typeof word === 'string')
    case 'reveal': return typeof msg.roundId === 'string' &&
      Number.isInteger(msg.position) && msg.position >= 0 && msg.position < maxCards &&
      Number.isInteger(msg.step) && msg.step >= 0 && msg.step < maxCards
    case 'configure': return typeof msg.roundId === 'string' && Number.isInteger(msg.rounds) &&
      msg.rounds >= 1 && msg.rounds <= 30 && validCardCount(msg.cardCount) &&
      (msg.drawMode === undefined || drawModes.includes(msg.drawMode)) &&
      (msg.permanentAI === undefined || typeof msg.permanentAI === 'boolean')
    case 'next': case 'reset': case 'summary': return typeof msg.roundId === 'string'
    case 'remove': return typeof msg.roundId === 'string' && typeof msg.id === 'string'
    case 'ai-add': return typeof msg.roundId === 'string' && validAIPin(msg.pin)
    case 'ai-remove': case 'ai-retry': case 'ai-abandon': return typeof msg.roundId === 'string'
    case 'language': return validLanguage(msg.language)
    case 'leave': return true
    default: return false
  }
}
