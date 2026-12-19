export const maxRoundPoints = 24

export function pointsFromDistance(distance: number, completedTurns = 1): number {
  return maxRoundPoints * completedTurns - distance
}
