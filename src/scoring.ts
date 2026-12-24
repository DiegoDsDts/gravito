import type { Result, State } from './protocol'

const maxRoundPoints = 24
export const compareNames = new Intl.Collator('en').compare

export function pointsFromDistance(distance: number, completedTurns = 1): number {
  return maxRoundPoints * completedTurns - distance
}

export function distance(order: string[], reference: string[]) {
  return order.reduce((sum, word, i) => sum + Math.abs(i - reference.indexOf(word)), 0)
}

export function rankingFor(state: State) {
  const completedTurns = state.phase === 'results' ? state.turn : Math.max(0, state.turn - 1)
  return state.players.filter(p => !state.permanentAI || !p.ai).map(player => ({
    name: player.name,
    points: pointsFromDistance(player.total, completedTurns)
  })).sort((a, b) => b.points - a.points || compareNames(a.name, b.name))
}

export function closestPair(results: Result[]) {
  let best: { ids: [string, string], points: number } | undefined
  let tied = false
  for (const [i, first] of results.entries()) {
    for (let j = i + 1; j < results.length; j++) {
      const second = results[j]
      const points = pointsFromDistance(distance(first.order, second.order))
      if (!best || points > best.points) {
        best = { ids: [first.id, second.id], points }
        tied = false
      } else if (points === best.points) {
        tied = true
      }
    }
  }
  return tied ? undefined : best
}
