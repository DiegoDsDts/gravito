import { cardLabel } from './cards'
import { t } from './i18n'
// Each card keeps its original layout slot. Only compositor transforms change
// during a drag, so a second move can interrupt an in-flight transition.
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
  let snapshot: string[]

  function paint() {
    cards.forEach((card, i) => {
      const index = order.indexOf(original[i])
      const offset = card === active && pointer !== undefined ? y - start : (index - i) * step
      card.style.transform = 'translate3d(0,' + offset + 'px,0)'
      if (positions[i] === index) return
      positions[i] = index
      labels[i].textContent = String(index + 1)
      card.setAttribute('aria-label', cardLabel(original[i]) + ', ' + t('position') + ' ' + (index + 1))
    })
  }
  function move(index: number) {
    const previousSlot = slot
    const target = Math.max(0, Math.min(last, index))
    if (slot !== target) {
      order.splice(target, 0, order.splice(slot, 1)[0])
      slot = target
      status.textContent = cardLabel(order[slot]) + ', ' + t('position') + ' ' + (slot + 1)
    }
    if (pointer !== undefined && slot === previousSlot) {
      // Between slot changes only the dragged card moves.
      active!.style.transform = 'translate3d(0,' + (y - start) + 'px,0)'
    } else paint()
  }
  function begin(card: HTMLButtonElement) {
    step = (cards[last].offsetTop - cards[0].offsetTop) / last
    snapshot = [...order]
    active = card
    slot = order.indexOf(original[cards.indexOf(card)])
    card.classList.add('held')
    card.setAttribute('aria-pressed', 'true')
  }
  function follow() {
    const i = cards.indexOf(active!)
    y = Math.max(start - i * step, Math.min(y, start + (last - i) * step))
    move(i + Math.round((y - start) / step))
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
    card.setAttribute('aria-pressed', 'false')
    paint()
    changed()
  }
  cards.forEach(card => {
    card.onpointerdown = event => {
      if (event.button !== 0 || !event.isPrimary || active) return
      event.preventDefault()
      const current = new DOMMatrix(getComputedStyle(card).transform).m42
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
    if (!list.isConnected) return resize.disconnect()
    step = (cards[last].offsetTop - cards[0].offsetTop) / last
    paint()
  })
  resize.observe(list)
  paint()
}
