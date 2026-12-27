const quiet = matchMedia('(prefers-reduced-motion: reduce)')

// The small canvas covers just the vertical axis of the logo, behind the words.
// Each grain spirals in from the space between the poles. A held word creates
// a third well: its influence falls off with distance and decays on release.
export function attraction(list: HTMLElement) {
  const layer = document.createElement('canvas')
  layer.className = 'attraction'
  layer.ariaHidden = 'true'
  const context = layer.getContext('2d')
  if (!context) return () => {}
  list.append(layer)
  const c = context
  const board = list.parentElement!
  // Measure the fixed layout while the poles animate into place.
  const poles = board.querySelectorAll<HTMLElement>('.pole-slot')
  const dots = Array.from(list.querySelectorAll<HTMLElement>('.body'))
  const lastSlot = dots.length - 1
  const center = lastSlot / 2
  let axis = 0, middle = 0, extent = 0, radius = 0
  let frame = 0, last = 0
  let position: number | undefined
  let step = 0
  let strength = 0, well = 0
  const grains = Array.from({length: 104}, (_, i) => ({
    side: i % 2 ? 1 : -1,
    phase: Math.random(),
    angle: Math.random() * Math.PI * 2,
    rate: .035 + Math.random() * .07,
    width: .3 + Math.random() * .7,
    size: .35 + Math.random() ** 3 * .85
  }))

  function size() {
    if (!list.isConnected) return stop()
    const bounds = list.getBoundingClientRect()
    step = (dots[lastSlot].parentElement!.offsetTop - dots[0].parentElement!.offsetTop) / lastSlot
    const upper = poles[0].getBoundingClientRect()
    const lower = poles[1].getBoundingClientRect()
    radius = parseFloat(getComputedStyle(dots[0].parentElement!).gridTemplateColumns) / 2
    if (!radius) return
    const top = upper.top + upper.height / 2
    extent = (lower.top + lower.height / 2 - top) / 2
    axis = Math.ceil(radius * 1.95)
    middle = Math.ceil(extent + axis)
    layer.style.left = radius - axis + 'px'
    layer.style.top = top + extent - middle - bounds.top + 'px'
    layer.style.width = 2 * axis + 'px'
    layer.style.height = 2 * middle + 'px'
    const ratio = Math.min(2, devicePixelRatio)
    layer.width = Math.ceil(2 * axis * ratio)
    layer.height = Math.ceil(2 * middle * ratio)
    c.setTransform(ratio, 0, 0, ratio, 0, 0)
    if (!frame) frame = requestAnimationFrame(draw)
  }

  function draw(now: number) {
    if (!list.isConnected) return stop()
    const held = position !== undefined && !quiet.matches
    const light = document.documentElement.classList.contains('light')
    const cool = light ? '#4264bc' : '#87a6ff'
    const warm = light ? '#c55030' : '#ff845e'
    const dt = Math.min(.065, (now - last) / 1000)
    last = now
    frame = quiet.matches ? 0 : requestAnimationFrame(draw)
    c.clearRect(0, 0, 2 * axis, 2 * middle)
    strength += ((held ? 1 : 0) - strength) * (1 - Math.exp(-dt * 11))
    if (quiet.matches) strength = 0
    if (held && position !== undefined) {
      well = middle + (position - center) * step
      const r = radius * .43
      // Only adjacent slots can form a bridge. Use the same coordinates
      // as the drag handler without forcing a layout during animation.
      const slot = Math.round(position)
      for (const neighbour of [slot - 1, slot + 1]) {
        if (neighbour < 0 || neighbour > lastSlot) continue
        const size = radius * .153 * (1 + Math.abs(center - neighbour) ** 1.5 * .15)
        bridge(well, r, middle + (neighbour - center) * step, size, position < center ? cool : warm)
      }
      for (const side of [-1, 1]) {
        bridge(well, r, middle + side * extent, radius, side < 0 ? cool : warm)
      }
    }
    for (const g of grains) {
      if (!quiet.matches) g.phase = (g.phase + dt * g.rate) % 1
      const t = 1 - g.phase
      const angle = g.angle + g.side * t * 5
      const fall = t ** 2.5
      const spread = radius * (1 + .88 * g.width * (1 - fall))
      const x = spread * Math.cos(angle)
      const y = middle + g.side * (extent * (1 - fall) + spread * Math.sin(angle))
      const pull = strength * Math.exp(-Math.abs(y - well) / (radius * 3.8))
      const px = x * (1 - .5 * pull) + Math.sin(angle * 2) * pull * radius
      const py = y + (well - y) * pull
      const distance = Math.hypot(px, Math.abs(py - middle) - extent)
      if (distance < radius || px > radius + 12) continue
      c.globalAlpha = Math.min(1, g.phase * 9, t * 12) * (.22 + .38 * g.width) * (light ? 1.12 : 1)
      c.fillStyle = py < middle ? cool : warm
      c.beginPath()
      c.arc(axis + px, py, g.size * 1.2 * (1 + .25 * pull), 0, Math.PI * 2)
      c.fill()
    }
  }

  function bridge(y: number, r: number, other: number, size: number, color: string) {
    const gap = Math.abs(other - y) - r - size
    const range = radius * 1.6
    if (gap > range || gap < -Math.min(r, size)) return
    const f = 1 - Math.max(0, gap / range)
    const sign = Math.sign(other - y)
    const a = y + sign * r * .52
    const b = other - sign * size * .52
    const mid = (a + b) / 2
    c.fillStyle = color
    c.globalAlpha = f * strength
    c.beginPath()
    c.moveTo(axis - r * .8, a)
    c.bezierCurveTo(axis - f * 2, mid, axis - f * 2, mid, axis - size * .8, b)
    c.lineTo(axis + size * .8, b)
    c.bezierCurveTo(axis + f * 2, mid, axis + f * 2, mid, axis + r * .8, a)
    c.fill()
  }

  function stop() {
    observer.disconnect()
    theme.disconnect()
    quiet.removeEventListener('change', size)
    cancelAnimationFrame(frame)
  }
  const observer = new ResizeObserver(size)
  observer.observe(list)
  const theme = new MutationObserver(() => {
    if (!frame) frame = requestAnimationFrame(draw)
  })
  theme.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
  quiet.addEventListener('change', size)
  return (value?: number) => { position = value }
}
