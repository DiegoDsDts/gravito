import type { State } from './protocol'
import { escape } from './markup'

const colors = ['#417457', '#65804b', '#847a42', '#936e3a', '#a36442', '#ad5843', '#b3473e']
const center = (position: number) => 50 + 100 * position

export function compareOrders(state: State, playerId: string) {
  const player = state.players.find(p => p.id === playerId)!
  const master = state.players.find(p => p.id === state.master)!
  const result = state.results.find(r => r.id === playerId)!
  const reference = state.results.find(r => r.id === master.id)!
  const positions = result.order.map((word, i) => {
    const target = reference.order.indexOf(word)
    return { word, target, gap: Math.abs(i - target) }
  })

  return `<div class="comparison-grid">
    <div class="comparison-name"><b>${escape(player.name)}</b><small>Distanza ${result.distance}</small></div>
    <div class="comparison-name master"><b>${escape(master.name)}</b><small>Master · Distanza ${reference.distance}</small></div>
    <ol class="comparison-cards">
      ${positions.map(({ word, gap, target }) =>
        `<li class="cell" style="--gap-color:${colors[gap]}">
          <span>${escape(word)}</span>
          <span class="difference" aria-hidden="true">${gap}</span>
          <span class="sr">Posizione del Master ${target + 1}, scarto ${gap}</span>
        </li>`).join('')}
    </ol>
    <svg class="connections" viewBox="0 0 100 700" preserveAspectRatio="none" aria-hidden="true">
      ${positions.map(({ target, gap }, i) => {
        const start = center(i)
        const end = center(target)
        return `<path data-gap="${gap}" d="M 0,${start} C 56,${start} 44,${end} 100,${end}" stroke="${colors[gap]}"/>`
      }).join('')}
    </svg>
    <ol class="comparison-cards master">
      ${reference.order.map(word => `<li class="cell">${escape(word)}</li>`).join('')}
    </ol>
  </div>`
}
