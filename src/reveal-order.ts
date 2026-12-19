import type { State } from './protocol'

const fromTop = [0, 6, 1, 5, 2, 4, 3]

export function nextReveals(state: State): number[] {
  if (state.phase !== 'revealing') return []
  const revealed = state.revealed ?? []
  if (!revealed.length) return [0, 6]
  const next = fromTop[revealed.length]
  return [revealed[0].positions[state.master] === 0 ? next : 6 - next]
}
