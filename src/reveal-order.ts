import type { State } from './protocol'

const fromTop = [0, 6, 1, 5, 2, 4, 3]

export function nextReveals(state: State): number[] {
  if (state.phase !== 'revealing') return []
  const revealed = state.revealed ?? []
  const next = fromTop[revealed.length]
  if (next === undefined) return []
  // Resume older rounds that had already started from the bottom card.
  return [revealed[0]?.positions[state.master] === 6 ? 6 - next : next]
}
