import { language } from './i18n'
import { saveRoom, type SavedRoom } from './session'
import type { DrawMode, Reply, Request, State } from './protocol'

const reconnecting = 'Connection lost. Reconnecting…'

interface Events {
  update: (state: State, me: string) => void
  notice: (message: string) => void
  pinRejected: (reason: string) => void
  failed: (message: string) => void
}

function randomCode() {
  const [value] = crypto.getRandomValues(new Uint32Array(1))
  return String(value % 1_000_000).padStart(6, '0')
}

export class Room {
  code: string
  private socket?: WebSocket
  private retry?: number
  private heartbeat?: number
  private attempts = 0
  private collisions = 0
  private state?: State
  private token: string
  private mode: 'create' | 'join' | 'resume'
  private active = false
  private lastSeen = 0
  hosting: boolean

  constructor(private name: string, code: string, private events: Events, saved?: SavedRoom) {
    this.code = code || randomCode()
    this.token = saved?.token || crypto.randomUUID()
    this.hosting = !code
    this.mode = saved ? 'resume' : code ? 'join' : 'create'
  }

  open() {
    this.active = true
    if (!navigator.onLine || this.socket) return
    clearTimeout(this.retry)
    this.attempts++
    const url = new URL('/api/rooms/' + this.code, location.href)
    url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
    url.search = new URLSearchParams({ name: this.name, mode: this.mode, language }).toString()
    const requestedLanguage = language
    const socket = this.socket = new WebSocket(url, this.token)
    socket.onopen = () => {
      if (this.socket === socket && requestedLanguage !== language) this.updateLanguage()
    }
    this.retry = window.setTimeout(() => this.lost(), 14000)
    socket.onclose = event => {
      if (this.socket !== socket) return
      if (event.code === 4001) {
        this.disconnect()
        this.events.failed('Session opened in another tab.')
      } else this.lost()
    }
    socket.onmessage = event => {
      if (this.socket !== socket) return
      this.lastSeen = Date.now()
      if (event.data === 'pong') return
      const msg = JSON.parse(event.data) as Reply
      if (msg.type === 'notice') {
        if (msg.pinRejected) this.events.pinRejected(msg.message)
        return this.events.notice(msg.message)
      }
      if (msg.type === 'error') {
        this.disconnect()
        if (msg.collision && this.mode === 'create' && ++this.collisions < 5) {
          this.code = randomCode()
          this.open()
        } else this.events.failed(msg.message)
        return
      }

      if (this.heartbeat === undefined) {
        saveRoom({ name: this.name, code: this.code, token: this.token })
        clearTimeout(this.retry)
        this.heartbeat = window.setInterval(() => {
          if (Date.now() - this.lastSeen > 45000) this.lost()
          else if (socket.readyState === WebSocket.OPEN) socket.send('ping')
        }, 15000)
      }
      this.attempts = 0
      this.mode = 'resume'
      this.state = msg.state
      this.hosting = msg.state.players[0].id === msg.me
      this.events.notice('')
      this.events.update(msg.state, msg.me)
    }
  }

  private lost() {
    this.disconnect()
    if (this.attempts < 5) {
      this.active = true
      this.events.notice(reconnecting)
      if (navigator.onLine) this.retry = window.setTimeout(() => this.open(), 2000)
    } else this.events.failed('Connection failed. Check your network and try again.')
  }

  resumeConnection() {
    if (this.active && !this.socket) this.open()
    else if (this.socket?.readyState === WebSocket.OPEN) this.socket.send('ping')
  }

  private send(message: Request) {
    if (this.socket?.readyState === WebSocket.OPEN && this.heartbeat !== undefined)
      this.socket.send(JSON.stringify(message))
    else this.events.notice(reconnecting)
  }

  submit(roundId: string, order: string[]) { this.send({ type: 'submit', roundId, order }) }
  reveal(roundId: string, position: number, step: number) { this.send({ type: 'reveal', roundId, position, step }) }
  showSummary(roundId: string) { this.send({ type: 'summary', roundId }) }
  updateLanguage() {
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify({ type: 'language', language }))
  }
  configure(rounds: number, cardCount: number, permanentAI: boolean, drawMode: DrawMode) {
    if (this.state) this.send({ type: 'configure', roundId: this.state.roundId, rounds, cardCount, permanentAI, drawMode })
  }
  addAI(pin: string) { if (this.state) this.send({ type: 'ai-add', roundId: this.state.roundId, pin }) }
  manageAI(type: 'ai-remove' | 'ai-retry' | 'ai-abandon') {
    if (this.state) this.send({ type, roundId: this.state.roundId })
  }
  next() { if (this.state) this.send({ type: 'next', roundId: this.state.roundId }) }
  reset() { if (this.state) this.send({ type: 'reset', roundId: this.state.roundId }) }
  remove(id: string) { if (this.state) this.send({ type: 'remove', roundId: this.state.roundId, id }) }

  leave() {
    if (this.socket?.readyState === WebSocket.OPEN && this.heartbeat !== undefined) this.send({ type: 'leave' })
    this.disconnect()
  }

  disconnect() {
    clearTimeout(this.retry)
    clearInterval(this.heartbeat)
    this.heartbeat = undefined
    this.active = false
    const socket = this.socket
    this.socket = undefined
    socket?.close()
  }
}
