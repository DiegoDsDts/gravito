import { cardLabel } from './cards'
import { t } from './i18n'
import { escape } from './markup'
import { nextReveals } from './reveal-order'
import { pointsFromDistance } from './scoring'
import type { State, RevealedWord } from './protocol'
import { colorForGap } from './card-colors'

function boardMarkup(name: string, master: boolean, count: number) {
  const label = escape(name)
  return `<section class="reveal-board${master ? ' is-master' : ''}" aria-label="${label}">
    <div class="board-player"><b title="${label}">${label}</b><small>${master ? 'Master' : ''}</small>
      <div class="round-points" hidden><strong></strong> <span>${t('points')}</span></div></div>
    <ol class="board-cards">
      ${Array.from({ length: count }, (_, i) => `<li class="reveal-card">
        <div class="card-faces">
          <div class="card-back">${i + 1}</div>
          <div class="card-front" tabindex="-1" aria-hidden="true"></div>
        </div>
        ${master ? `<button class="reveal-action" aria-label="${t('Reveal card')} ${i + 1}" hidden></button>` : ''}
      </li>`).join('')}
    </ol>
  </section>`
}

export class RoundBoards {
  readonly roundId: string
  private readonly columns: Map<string, { cards: NodeListOf<HTMLElement>, score: HTMLElement }>
  private readonly buttons: HTMLButtonElement[]
  private step = 0

  constructor(readonly root: HTMLElement, state: State, viewerId: string, onReveal: (position: number, step: number) => void,
    private onExplain: (item: RevealedWord) => void) {
    this.roundId = state.roundId
    const master = state.players.find(p => p.id === state.master)!
    const viewer = state.players.find(p => p.id === viewerId && p.id !== state.master)
    const players = [
      ...(viewer ? [viewer] : []),
      master,
      ...state.players.filter(p => p !== master && p !== viewer),
    ]
    root.innerHTML = players.map(p => boardMarkup(p.name, p.id === state.master, state.words.length)).join('')
    const columns = root.querySelectorAll<HTMLElement>('.reveal-board')
    this.columns = new Map(players.map((p, i) => [p.id, {
      cards: columns[i].querySelectorAll<HTMLElement>('.reveal-card'),
      score: columns[i].querySelector<HTMLElement>('.round-points')!,
    }]))
    this.buttons = Array.from(root.querySelectorAll('.reveal-action'))
    this.buttons.forEach((button, position) => {
      button.onclick = () => onReveal(position, this.step)
    })
  }

  private select(item: RevealedWord) {
    for (const button of this.root.querySelectorAll<HTMLButtonElement>('.explain-card'))
      button.setAttribute('aria-pressed', String(button.dataset.word === item.word))
    this.onExplain(item)
  }

  update(state: State, canReveal: boolean) {
    const reference = state.results.find(r => r.id === state.master)
    // A round completed before this release has full results but no reveal history.
    const revealed: RevealedWord[] = state.revealed ?? reference?.order.map(word => ({
      word, positions: Object.fromEntries(state.results.map(r => [r.id, r.order.indexOf(word)]))
    })) ?? []
    const active = canReveal ? nextReveals(state) : []
    const previousFocus = this.buttons.findIndex(button => button === document.activeElement)

    for (const item of revealed.slice(this.step)) {
      const { word, positions } = item
      const label = escape(cardLabel(word))
      const masterPosition = positions[state.master]
      const bestGap = Math.min(...state.players.filter(p => p.id !== state.master)
        .map(p => Math.abs(positions[p.id] - masterPosition)))
      for (const [id, column] of this.columns) {
        const card = column.cards[positions[id]]
        const front = card.querySelector<HTMLElement>('.card-front')!
        const master = id === state.master
        const gap = Math.abs(positions[id] - masterPosition)
        front.style.backgroundColor = colorForGap(master ? bestGap : gap, state.words.length)
        front.innerHTML = `<span>${label}</span>${master ? '' :
          `<span class="difference" aria-hidden="true">${gap ? `-${gap}` : '0'}</span><span class="sr">${gap === 0 ? t('No points lost') : `${gap} ${gap === 1 ? t('point lost') : t('points lost')}`}</span>`}`
        front.removeAttribute('aria-hidden')
        card.querySelector('.card-back')!.setAttribute('aria-hidden', 'true')
        card.classList.toggle('exact', (master ? bestGap : gap) === 0)
        card.classList.add('is-revealed')
        if (item.explanations) {
          const button = document.createElement('button')
          button.className = 'explain-card'
          button.dataset.word = word
          button.setAttribute('aria-label', t('GravitAI explanations') + ' · ' + cardLabel(word))
          button.setAttribute('aria-controls', 'ai-explanation')
          button.onclick = () => {
            this.select(item)
            document.getElementById('ai-explanation')?.scrollIntoView({ block: 'nearest' })
          }
          card.append(button)
        }
      }
    }

    const last = revealed.at(-1)
    if (last?.explanations && revealed.length > this.step) this.select(last)
    this.step = revealed.length
    this.buttons.forEach((button, i) => { button.hidden = !active.includes(i) })
    if (previousFocus >= 0 && !active.includes(previousFocus)) {
      const focus = active.length ? this.buttons[active[0]] :
        this.buttons[previousFocus].parentElement!.querySelector<HTMLElement>('.card-front')
      focus?.focus({ preventScroll: true })
    }
    for (const result of state.results) {
      if (state.permanentAI && result.id === state.master) continue
      const score = this.columns.get(result.id)!.score
      score.querySelector('strong')!.textContent = String(pointsFromDistance(result.distance, 1, state.words.length))
      score.hidden = false
    }
  }
}
