import type { State } from './protocol'

export function nextReveals(state: State): number[] {
  if (state.phase !== 'revealing') return []
  const revealed = state.revealed ?? []
  const step = revealed.length
  const last = state.words.length - 1
  if (step > last) return []
  const next = step % 2 ? last - Math.floor(step / 2) : step / 2
  // Resume older rounds that had already started from the bottom card.
  return [revealed[0]?.positions[state.master] === last ? last - next : next]
}
