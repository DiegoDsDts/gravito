// The same radial distribution at two scales: the masses at the edges of the
// screen and the poles next to the words. Density increases toward the body.
export function atmosphere() {
  const masses = document.querySelectorAll<HTMLElement>('.mass')
  masses.forEach((mass, i) => {
    const field = document.createElement('canvas')
    const resolution = Math.min(1400, Math.max(720, innerWidth * 2))
    field.width = field.height = resolution
    const c = field.getContext('2d')
    if (!c) return
    c.scale(resolution / 1400, resolution / 1400)
    const rgb = i ? '255 132 94' : '135 166 255'
    let seed = 97 + i
    const random = () => (seed = seed * 16807 % 2147483647) / 2147483647
    c.fillStyle = 'rgb(' + rgb + ')'
    for (let n = 0; n < 3700; n++) {
      const t = random()
      const a = random() * Math.PI * 2
      const r = 350 + 310 * t ** 2.6
      c.globalAlpha = (.3 + .7 * random()) * (1 - .78 * t)
      c.beginPath()
      c.arc(700 + r * Math.cos(a), 700 + r * Math.sin(a), .5 + 2.7 * random() ** 5, 0, Math.PI * 2)
      c.fill()
    }
    mass.append(field)
  })
}

export function avatar(name: string) {
  let hash = 0
  for (const char of name) hash = (hash * 31 + char.charCodeAt(0)) >>> 0
  return `<i class="avatar" aria-hidden="true" style="--mix:${hash % 101}%"></i>`
}
