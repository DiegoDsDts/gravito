import Peer, { type DataConnection, type PeerOptions } from 'peerjs'
import { Game } from './engine'
import { deck } from './data'
import { saveRoom, type SavedRoom } from './session'
import { isRequest, type Reply, type Request, type State } from './protocol'

function randomCode() {
  const [value] = crypto.getRandomValues(new Uint32Array(1))
  return String(value % 1_000_000).padStart(6, '0')
}

const options: PeerOptions = import.meta.env.DEV && import.meta.env.VITE_SIGNAL_PORT
  ? { host: location.hostname, port: Number(import.meta.env.VITE_SIGNAL_PORT), secure: false, config: { iceServers: [] } }
  : {}

interface Events {
  update: (state: State, me: string) => void
  notice: (message: string) => void
  failed: (message: string) => void
}

interface Link {
  connection: DataConnection
  lastSeen: number
}

function send(connection: DataConnection, msg: Request | Reply) {
  if (connection.open) connection.send(msg)
}

const heartbeatTimeout = 45000

const hostId = (code: string) => 'gravito-v2-' + code

export class Room {
  code: string
  private game?: Game
  private peer?: Peer
  private upstream?: Link
  private links = new Map<string, Link>()
  private identities = new Map<string, string>()
  private timer?: number
  private retry?: number
  private attempts = 0
  private connected = false
  private waitingForNetwork = false
  private token: string
  private recovering: boolean
  private restoringHost: boolean

  constructor(private name: string, code: string, private events: Events, saved?: SavedRoom) {
    this.code = code || randomCode()
    this.recovering = !!saved
    this.restoringHost = !!saved?.host
    if (!code || saved?.host) {
      this.game = new Game(name, deck, saved?.host?.game)
      this.identities = new Map(saved?.host?.identities)
      this.game.state.players.forEach((p, index) => { p.online = index === 0 })
    }
    const key = 'gravito:' + this.code
    this.token = sessionStorage.getItem(key) || crypto.randomUUID()
    if (code) sessionStorage.setItem(key, this.token)
  }

  get hosting() { return !!this.game }

  open() {
    this.waitingForNetwork = !navigator.onLine
    if (this.waitingForNetwork) return
    this.attempts++
    const peer = this.peer = this.hosting ? new Peer(hostId(this.code), options) : new Peer(options)
    this.startTimeout('Connessione scaduta. Verifica la rete e riprova.')
    peer.on('open', () => {
      if (this.peer !== peer) return
      if (this.game) {
        this.ready()
        this.broadcast()
      } else if (!this.upstream) {
        this.connect(peer)
      }
    })
    peer.on('connection', conn => {
      if (this.game && this.peer === peer) this.accept(conn)
      else conn.close()
    })
    peer.on('error', error => {
      if (peer !== this.peer) return
      if (this.hosting && !this.restoringHost && error.type === 'unavailable-id' && !this.connected && this.attempts < 5) {
        this.disconnect()
        this.code = randomCode()
        this.open()
      } else if (!this.connected) {
        this.lost(error.type === 'peer-unavailable'
          ? 'Stanza non trovata. Controlla il codice e verifica che l’host sia online.'
          : 'Connessione non riuscita. Verifica la rete o riprova tra poco.')
      }
    })
    peer.on('disconnected', () => {
      if (this.peer !== peer || !this.connected || !this.game) return
      this.events.notice('Server di connessione irraggiungibile. Riprovo…')
    })
  }

  private startTimeout(reason: string) {
    clearTimeout(this.retry)
    this.retry = window.setTimeout(() => {
      if (!this.connected) this.lost(reason)
    }, 14000)
  }

  private ready() {
    clearTimeout(this.retry)
    this.attempts = 0
    this.recovering = false
    this.connected = true
    this.events.notice('')
    clearInterval(this.timer)
    this.timer = window.setInterval(() => {
      if (this.game) {
        if (this.peer?.disconnected && !this.peer.destroyed) this.peer.reconnect()
        for (const [id, link] of this.links) {
          if (Date.now() - link.lastSeen > heartbeatTimeout) this.drop(id, link)
        }
      } else if (this.upstream) {
        if (Date.now() - this.upstream.lastSeen > heartbeatTimeout) this.lost('L’host non risponde.')
        else send(this.upstream.connection, { type: 'ping' })
      }
    }, 5000)
  }

  private connect(peer: Peer) {
    this.startTimeout('L’host non risponde. Controlla che la stanza sia aperta. Se il problema continua, prova un’altra rete.')
    const connection = peer.connect(hostId(this.code), { reliable: true, serialization: 'json' })
    const link = this.upstream = { connection, lastSeen: Date.now() }
    connection.on('open', () => send(connection, { type: 'join', name: this.name, token: this.token }))
    connection.on('data', data => {
      if (this.upstream !== link) return
      link.lastSeen = Date.now()
      const msg = data as Reply
      if (msg.type === 'error') {
        this.disconnect()
        this.events.failed(msg.message)
        return
      }
      if (msg.type === 'state') {
        if (!this.connected) this.ready()
        saveRoom({ name: this.name, code: this.code })
        this.events.update(msg.state, msg.me)
      }
    })
    const lost = () => {
      if (this.upstream === link) this.lost('Connessione con l’host interrotta.')
    }
    connection.on('close', lost)
    connection.on('error', lost)
  }

  private lost(reason: string) {
    const reconnecting = this.connected || !!this.upstream?.connection.open || this.recovering
    this.disconnect()
    if (reconnecting && (!this.game || this.restoringHost) && this.attempts < 5) {
      this.recovering = true
      this.events.notice('Connessione interrotta. Riconnessione in corso…')
      this.retry = window.setTimeout(() => this.open(), 2000)
    } else this.events.failed(reason)
  }

  resumeConnection() {
    if (this.waitingForNetwork) {
      this.open()
    } else if (this.game && this.connected && this.peer?.disconnected && !this.peer.destroyed) {
      this.peer.reconnect()
    } else if (this.upstream) {
      send(this.upstream.connection, { type: 'ping' })
    }
  }

  private accept(connection: DataConnection) {
    const game = this.game!
    const link = { connection, lastSeen: Date.now() }
    let id = ''
    const timeout = window.setTimeout(() => { if (!id) connection.close() }, 15000)
    connection.on('data', msg => {
      if (!isRequest(msg)) return
      link.lastSeen = Date.now()
      if (!id && msg.type === 'join') {
        const known = this.identities.get(msg.token)
        let player = game.state.players.find(p => p.id === known)
        if (!player) {
          try { player = game.join(msg.name) }
          catch (error) {
            send(connection, { type: 'error', message: (error as Error).message })
            return
          }
          this.identities.set(msg.token, player.id)
        }
        id = player.id
        const previous = this.links.get(id)
        this.links.set(id, link)
        previous?.connection.close()
        player.online = true
        this.broadcast()
      } else if (this.links.get(id) === link) {
        if (msg.type === 'ping') send(connection, { type: 'pong' })
        if (msg.type === 'leave') this.drop(id, link, true)
        if (msg.type === 'reveal' && game.reveal(id, msg.roundId, msg.position, msg.step)) this.broadcast()
        if (msg.type === 'submit') {
          game.submit(id, msg.roundId, msg.order)
          this.broadcast()
        }
      }
    })
    const close = () => {
      clearTimeout(timeout)
      this.drop(id, link)
    }
    connection.on('close', close)
    connection.on('error', close)
  }

  private drop(id: string, link: Link, leave = false) {
    if (this.links.get(id) !== link) return
    this.links.delete(id)
    link.connection.close()
    const p = this.game!.state.players.find(p => p.id === id)
    if (p) p.online = false
    if (leave) this.game!.remove(id)
    this.broadcast()
  }

  private broadcast() {
    const game = this.game!
    const state = game.state
    for (const [token, id] of this.identities) {
      if (!state.players.some(p => p.id === id)) this.identities.delete(token)
    }
    saveRoom({ name: this.name, code: this.code, host: { game: game.snapshot(), identities: [...this.identities] } })
    for (const [me, link] of this.links) send(link.connection, { type: 'state', me, state })
    this.events.update(state, state.players[0].id)
  }

  submit(roundId: string, order: string[]) {
    if (this.game) {
      this.game.submit(this.game.state.players[0].id, roundId, order)
      this.broadcast()
    } else if (this.upstream) send(this.upstream.connection, { type: 'submit', roundId, order })
  }

  reveal(roundId: string, position: number, step: number) {
    if (this.game) {
      if (this.game.reveal(this.game.state.players[0].id, roundId, position, step)) this.broadcast()
    } else if (this.upstream) send(this.upstream.connection, { type: 'reveal', roundId, position, step })
  }

  configure(rounds: number, randomPoles: boolean) {
    if (this.game?.state.phase !== 'lobby' || !Number.isInteger(rounds) || rounds < 1 || rounds > 30) return
    this.game.state.rounds = rounds
    this.game.state.randomPoles = randomPoles
    this.broadcast()
  }

  showSummary(roundId: string) {
    const state = this.game?.state
    if (!state || state.phase !== 'results' || state.roundId !== roundId || state.summaryShown) return
    state.summaryShown = true
    this.broadcast()
  }

  next() { if (this.game) { this.game.next(); this.broadcast() } }
  reset() { if (this.game) { this.game.reset(); this.broadcast() } }
  remove(id: string) {
    if (this.game && !this.links.has(id)) { this.game.remove(id); this.broadcast() }
  }

  leave() {
    if (this.upstream) send(this.upstream.connection, { type: 'leave' })
    this.disconnect()
  }

  disconnect() {
    clearInterval(this.timer)
    clearTimeout(this.retry)
    this.connected = false
    this.waitingForNetwork = false
    this.upstream = undefined
    const peer = this.peer
    this.peer = undefined
    this.links.clear()
    peer?.destroy()
  }
}
