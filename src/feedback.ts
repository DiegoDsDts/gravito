const quiet = matchMedia('(prefers-reduced-motion: reduce)')
const sound = document.querySelector<HTMLInputElement>('#sound')!
const haptics = document.querySelector<HTMLInputElement>('#haptics')!
const mobile = navigator.maxTouchPoints > 0 && matchMedia('(pointer: coarse)').matches
haptics.parentElement!.hidden = !mobile || typeof navigator.vibrate !== 'function'
let audio: AudioContext | undefined
const notes = [880, 740, 659, 554, 494, 440, 370, 330, 277] // A major pentatonic
for (const control of [sound, haptics]) {
  const key = 'gravito:' + control.id
  try { control.checked = localStorage.getItem(key) !== 'off' } catch {}
  control.onchange = () => {
    try { localStorage.setItem(key, control.checked ? 'on' : 'off') } catch {}
    if (control === sound && control.checked) tone(659)
  }
}

function tone(hz: number, duration = .14, level = .045) {
  if (!sound.checked || !window.AudioContext) return
  try {
    audio ??= new AudioContext()
    if (audio.state === 'suspended') void audio.resume().catch(() => {})
    const t = audio.currentTime
    const osc = audio.createOscillator()
    const gain = audio.createGain()
    osc.frequency.setValueAtTime(hz * 1.05, t)
    osc.frequency.exponentialRampToValueAtTime(hz, t + .025)
    gain.gain.setValueAtTime(0, t)
    gain.gain.linearRampToValueAtTime(level, t + .008)
    gain.gain.exponentialRampToValueAtTime(.0001, t + duration)
    osc.connect(gain).connect(audio.destination)
    osc.start()
    osc.stop(t + duration)
  } catch { /* Audio may be disabled by the browser. */ }
}

const field = document.querySelector<HTMLCanvasElement>('#field')!
const ctx = field.getContext('2d')
type Particle = { x: number, y: number, dx: number, dy: number, age: number, color: string, radius: number }
const particles: Particle[] = []
let frame = 0
let last = 0

function burst(x: number, y: number, color: string, count: number, speed: number) {
  if (!ctx || quiet.matches) return
  if (!frame) {
    const scale = Math.min(2, devicePixelRatio)
    field.width = innerWidth * scale
    field.height = innerHeight * scale
    ctx.scale(scale, scale)
    last = performance.now()
    frame = requestAnimationFrame(draw)
  }
  for (let i = 0; i < count; i++) {
    const angle = Math.random() * Math.PI * 2
    const v = speed * (.2 + Math.random())
    particles.push({x, y, dx: Math.cos(angle) * v, dy: Math.sin(angle) * v,
      age: 0, color: i % 3 ? color : '#fcf8f2', radius: 1 + Math.random() * 2.5})
  }
}

function draw(time: number) {
  const dt = Math.max(0, Math.min(32, time - last)) / 16.67
  last = time
  const c = ctx!
  c.clearRect(0, 0, field.width, field.height)
  if (quiet.matches) {
    particles.length = 0
  }
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i]
    p.age += dt / 32
    if (p.age >= 1) { particles.splice(i, 1); continue }
    p.x += p.dx * dt
    p.y += p.dy * dt
    p.dx *= .95 ** dt
    p.dy *= .95 ** dt
    c.globalAlpha = 1 - p.age
    c.fillStyle = p.color
    c.beginPath()
    c.arc(p.x, p.y, p.radius * (1 - p.age), 0, Math.PI * 2)
    c.fill()
  }
  frame = particles.length ? requestAnimationFrame(draw) : 0
  if (!frame) field.width = 0
}

export function celebrate() {
  for (const x of [.2, .5, .8]) burst(x * innerWidth, innerHeight * .3, x === .5 ? '#87a6ff' : '#ff845e', 45, 14)
}

const accents = ['#87a6ff', '#9b9fed', '#af99d7', '#c394bd', '#d78f9c', '#eb897c', '#ff845e']

export function displace(card: HTMLElement) {
  if (!quiet.matches) card.animate([
    {scale: '1'}, {scale: '.966 .9', offset: .36}, {scale: '1'}
  ], {id: 'bounce', duration: 225, easing: 'ease-out'})
}

export function lift(card: HTMLElement, list: HTMLElement, index: number, lastSlot: number) {
  let slot = index
  const poles = list.parentElement!.querySelectorAll<HTMLElement>('.pole')
  function highlight() {
    card.style.setProperty('--charge', accents[Math.round(slot * (accents.length - 1) / lastSlot)])
    if (quiet.matches) return
    poles[0].style.setProperty('--pull', String(Math.max(0, 1 - 2 * slot / lastSlot)))
    poles[1].style.setProperty('--pull', String(Math.max(0, 2 * slot / lastSlot - 1)))
  }
  tone(notes[index] / 2, .11)
  highlight()
  return {
    move(target: number) {
      if (slot === target) return
      slot = target
      highlight()
      tone(notes[target])
      if (mobile && haptics.checked && !quiet.matches) navigator.vibrate?.(6)
    },
    end(cancel: boolean) {
      poles.forEach(pole => pole.style.removeProperty('--pull'))
      if (cancel) return
      tone(notes[slot] / 2, .23)
      if (!quiet.matches) card.animate([
        {scale: '1.035'}, {scale: '.98', offset: .48}, {scale: '1.009', offset: .78}, {scale: '1'}
      ], {id: 'bounce', duration: 245, easing: 'ease-out'})
    }
  }
}
