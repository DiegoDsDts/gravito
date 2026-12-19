import type { GameSnapshot } from './engine'

export interface SavedRoom {
  name: string
  code: string
  host?: { game: GameSnapshot, identities: [string, string][] }
}

const roomKey = 'gravito:room:v1'
const draftKey = 'gravito:draft:v1'

function read<T>(key: string): T | undefined {
  try {
    return JSON.parse(sessionStorage.getItem(key) ?? 'null') ?? undefined
  } catch {
    return undefined
  }
}

export const savedRoom = () => read<SavedRoom>(roomKey)
export function saveRoom(room: SavedRoom) {
  sessionStorage.setItem(roomKey, JSON.stringify(room))
}

export function forgetRoom() {
  sessionStorage.removeItem(roomKey)
  sessionStorage.removeItem(draftKey)
}

export function restoreOrder(roundId: string, words: string[]) {
  const draft = read<{ roundId: string, order: string[] }>(draftKey)
  if (draft?.roundId === roundId && draft.order.length === words.length &&
      words.every(word => draft.order.includes(word))) return draft.order
  return [...words]
}

export function saveOrder(roundId: string, order: string[]) {
  sessionStorage.setItem(draftKey, JSON.stringify({ roundId, order }))
}
