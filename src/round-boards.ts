import { escape } from './markup'
import { nextReveals } from './reveal-order'
import { pointsFromDistance } from './scoring'
import type { State } from './protocol'
import { colorForGap } from './card-colors'

function boardMarkup(name: string, master: boolean) {
  return `<section class="reveal-board${master ? ' is-master' : ''}" aria-label="${escape(name)}">
    <div class="board-player"><b title="${escape(name)}">${escape(name)}</b><small>${master ? 'Master' : ''}</small>
      <div class="round-points" hidden><strong></strong> <span>punti</span></div></div>
    <ol class="board-cards">
      ${Array.from({ length: 7 }, (_, i) => `<li class="reveal-card">
        <div class="card-faces">
          <div class="card-back">${i + 1}</div>
          <div class="card-front" tabindex="-1" aria-hidden="true"></div>
        </div>
        ${master ? `<button class="reveal-action" aria-label="Scopri carta ${i + 1}" hidden></button>` : ''}
      </li>`).join('')}
    </ol>
  </section>`
}

export class RoundBoards {
  readonly roundId: string
  private readonly columns: Map<string, HTMLElement>
  private readonly buttons: HTMLButtonElement[]
  private step = 0

  constructor(readonly root: HTMLElement, state: State, onReveal: (position: number, step: number) => void) {
    this.roundId = state.roundId
    const players = [state.players.find(p => p.id === state.master)!, ...state.players.filter(p => p.id !== state.master)]
    root.innerHTML = players.map(p => boardMarkup(p.name, p.id === state.master)).join('')
    const columns = root.querySelectorAll<HTMLElement>('.reveal-board')
    this.columns = new Map(players.map((p, i) => [p.id, columns[i]]))
    this.buttons = Array.from(root.querySelectorAll('.reveal-action'))
    this.buttons.forEach((button, position) => {
      button.onclick = () => onReveal(position, this.step)
    })
  }

  update(state: State, canReveal: boolean) {
    const reference = state.results.find(r => r.id === state.master)
    // A round completed before this release has full results but no reveal history.
    const revealed = state.revealed ?? reference?.order.map(word => ({
      word, positions: Object.fromEntries(state.results.map(r => [r.id, r.order.indexOf(word)]))
    })) ?? []
    const active = canReveal ? nextReveals(state) : []
    const previousFocus = this.buttons.findIndex(button => button === document.activeElement)

    for (const { word, positions } of revealed.slice(this.step)) {
      const masterPosition = positions[state.master]
      const bestGap = Math.min(...state.players.filter(p => p.id !== state.master)
        .map(p => Math.abs(positions[p.id] - masterPosition)))
      for (const [id, column] of this.columns) {
        const card = column.querySelectorAll('.reveal-card')[positions[id]]
        const front = card.querySelector<HTMLElement>('.card-front')!
        const master = id === state.master
        const gap = Math.abs(positions[id] - masterPosition)
        front.style.backgroundColor = colorForGap(master ? bestGap : gap)
        front.innerHTML = `<span>${escape(word)}</span>${master ? '' :
          `<span class="difference" aria-hidden="true">${gap ? `-${gap}` : '0'}</span><span class="sr">${gap === 0 ? 'Nessun punto perso' : `${gap} ${gap === 1 ? 'punto perso' : 'punti persi'}`}</span>`}`
        front.removeAttribute('aria-hidden')
        card.querySelector('.card-back')!.setAttribute('aria-hidden', 'true')
        card.classList.toggle('exact', (master ? bestGap : gap) === 0)
        card.classList.add('is-revealed')
      }
    }

    this.step = revealed.length
    this.buttons.forEach((button, i) => { button.hidden = !active.includes(i) })
    if (previousFocus >= 0 && !active.includes(previousFocus)) {
      const focus = active.length ? this.buttons[active[0]] :
        this.buttons[previousFocus].parentElement!.querySelector<HTMLElement>('.card-front')
      focus?.focus({ preventScroll: true })
    }
    for (const result of state.results) {
      const score = this.columns.get(result.id)!.querySelector<HTMLElement>('.round-points')!
      score.querySelector('strong')!.textContent = String(pointsFromDistance(result.distance))
      score.hidden = false
    }
  }
}
