import { cardLabel } from './cards'
import { t } from './i18n'
import { attraction } from './attraction'
import { lift, displace } from './feedback'

// Keep translation separate from the scale animations so the card stays under the
// pointer, even if a new drag interrupts the previous transition.
export function sortable(list: HTMLElement, order: string[], changed: () => void) {
  const cards = Array.from(list.querySelectorAll('button'))
  const status = document.querySelector<HTMLElement>('#position')!
  const labels = cards.map(card => card.querySelector('span')!)
  const positions = cards.map(() => -1)
  const last = cards.length - 1
  const original = [...order]
  let active: HTMLButtonElement | undefined
  let pointer: number | undefined
  let start = 0
  let slot = 0
  let step = 0
  let frame = 0
  let y = 0
  let feedback: ReturnType<typeof lift>
  let snapshot: string[]

  function paint() {
    cards.forEach((card, i) => {
      const index = order.indexOf(original[i])
      const offset = card === active && pointer !== undefined ? y - start : (index - i) * step
      card.style.translate = '0 ' + offset + 'px'
      if (positions[i] === index) return
      positions[i] = index
      if (active && active !== card) displace(card)
      card.style.setProperty('--mix', (index + 1) * 100 / (cards.length + 1) + '%')
      card.style.setProperty('--size', String(1 + Math.abs(last / 2 - index) ** 1.5 * .15))
      labels[i].textContent = String(index + 1)
      card.setAttribute('aria-label', cardLabel(original[i]) + ', ' + t('position') + ' ' + (index + 1))
    })
  }
  function move(index: number, position = index) {
    const target = Math.max(0, Math.min(last, index))
    attract(Math.max(0, Math.min(last, position)))
    if (target === slot && pointer !== undefined) {
      active!.style.translate = '0 ' + (y - start) + 'px'
      return
    }
    feedback.move(target)
    if (slot !== target) {
      order.splice(target, 0, order.splice(slot, 1)[0])
      slot = target
      status.textContent = cardLabel(order[slot]) + ', ' + t('position') + ' ' + (slot + 1)
    }
    paint()
  }
  function begin(card: HTMLButtonElement) {
    step = (cards[last].offsetTop - cards[0].offsetTop) / last
    snapshot = [...order]
    active = card
    slot = order.indexOf(original[cards.indexOf(card)])
    for (const animation of card.getAnimations()) {
      if (animation.id === 'bounce') animation.cancel()
    }
    attract(slot)
    feedback = lift(card, list, slot, last)
    card.classList.add('held')
    card.setAttribute('aria-pressed', 'true')
  }
  function follow() {
    const i = cards.indexOf(active!)
    y = Math.max(start - i * step, Math.min(y, start + (last - i) * step))
    move(i + Math.round((y - start) / step), i + (y - start) / step)
  }
  function finish(cancel = false) {
    if (!active) return
    cancelAnimationFrame(frame)
    if (cancel) order.splice(0, order.length, ...snapshot)
    const card = active
    active = undefined
    if (pointer !== undefined && card.hasPointerCapture(pointer)) card.releasePointerCapture(pointer)
    pointer = undefined
    card.classList.remove('held')
    attract()
    feedback.end(cancel)
    card.setAttribute('aria-pressed', 'false')
    paint()
    changed()
  }
  cards.forEach(card => {
    card.onpointerdown = event => {
      if (event.button !== 0 || !event.isPrimary || active) return
      event.preventDefault()
      const current = parseFloat(getComputedStyle(card).translate.split(' ')[1]) || 0
      start = event.clientY - current
      y = event.clientY
      pointer = event.pointerId
      card.setPointerCapture(pointer)
      begin(card)
      paint()
    }
    card.onpointermove = event => {
      if (event.pointerId !== pointer) return
      y = event.clientY
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(follow)
    }
    card.onpointerup = event => {
      if (event.pointerId !== pointer) return
      y = event.clientY
      follow()
      finish()
    }
    card.onpointercancel = event => { if (pointer === event.pointerId) finish(true) }
    card.onlostpointercapture = event => { if (pointer === event.pointerId) finish(true) }
    card.onkeydown = event => {
      if (pointer !== undefined || ![' ', 'Enter', 'ArrowUp', 'ArrowDown', 'Escape'].includes(event.key)) return
      event.preventDefault()
      if (event.key === 'Escape') return finish(true)
      if (event.key === ' ' || event.key === 'Enter') {
        if (!event.repeat) active ? finish() : begin(card)
        return
      }
      const quick = !active
      if (quick) begin(card)
      move(slot + (event.key === 'ArrowUp' ? -1 : 1))
      if (quick) finish()
      else changed()
    }
    card.onblur = () => { if (active === card && pointer === undefined) finish() }
  })
  const resize = new ResizeObserver(() => {
    if (!list.isConnected) {
      if (active) feedback.end(true)
      resize.disconnect()
      return
    }
    step = (cards[last].offsetTop - cards[0].offsetTop) / last
    paint()
  })
  resize.observe(list)
  const attract = attraction(list)
  paint()
}
