import { DurableObject } from 'cloudflare:workers'
import { Game, samePlayerName, type GameSnapshot } from '../src/engine'
import { isRequest, validLanguage, type Language, validName, type Reply } from '../src/protocol'
import { deck } from './deck'
import { enabled, infer, measuredCost, prepare, timeoutMs, type AISettings, type Decision } from './ai'
import { AIBudget } from './budget'

export { AIBudget }

interface Env extends AISettings {
  CREATIONS: RateLimit
  CONNECTIONS: RateLimit
  ROOMS: DurableObjectNamespace<GameRoom>
  AI_BUDGET: DurableObjectNamespace<AIBudget>
}
interface Operation {
  round: string
  player: string
  attempt: number
  status: 'queued' | 'running' | 'failed' | 'done'
  deadline?: number
  message?: string
  decision?: Decision
}

interface SavedGame {
  game: GameSnapshot
  identities: [string, string][]
  expires: number
  ai?: Operation
}

interface Session {
  id: string
  language: Language
  connected: number
  windowStart: number
  messages: number
}

const maxPlayers = 20
const aiName = 'GravitAI'
const aiFailure = 'GravitAI did not respond. The host can retry or restart without AI.'
const aiUnavailable = 'GravitAI is temporarily unavailable or has reached its usage limit.'
const missing = 'Room not found. Check the code.'
const invalid = 'Invalid action.'

export default {
  async fetch(request, env) {
    const url = new URL(request.url)
    const match = /^\/api\/rooms\/(\d{6})$/.exec(url.pathname)
    if (!match) return new Response('Not found', { status: 404 })
    if (request.method !== 'GET' || request.headers.get('Upgrade')?.toLowerCase() !== 'websocket')
      return new Response('WebSocket required', { status: 426 })
    if (request.headers.get('Origin') !== url.origin)
      return new Response('Invalid origin', { status: 403 })
    const key = request.headers.get('CF-Connecting-IP') ?? 'local'
    const limiter = url.searchParams.get('mode') === 'create' ? env.CREATIONS : env.CONNECTIONS
    if (!(await limiter.limit({ key })).success)
      return new Response('Too many requests', { status: 429, headers: { 'Retry-After': '60' } })
    return env.ROOMS.getByName(match[1]).fetch(request)
  },
} satisfies ExportedHandler<Env>

export class GameRoom extends DurableObject<Env> {
  protected lifetime = 24 * 60 * 60 * 1000
  private game?: Game
  private identities = new Map<string, string>()
  private expires = 0
  private ai?: Operation

  private get budget() { return this.env.AI_BUDGET.getByName('deployment') }

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'))
    void ctx.blockConcurrencyWhile(async () => {
      const room = await ctx.storage.get<SavedGame>('room')
      if (!room) return
      this.game = new Game('', deck, room.game)
      const bot = this.game.state.players.find(player => player.ai)
      if (bot) bot.name = aiName
      this.identities = new Map(room.identities)
      this.expires = room.expires
      this.ai = room.ai
      // Convert decisions saved before per-language maps, including partial reveals.
      const decision = this.ai?.decision
      if (decision && typeof decision.explanations[decision.order[0]] === 'string') {
        const old = decision as unknown as { explanations: Record<string, string>, explanationsIt?: Record<string, string> }
        this.ai!.decision = { order: decision.order, explanations: Object.fromEntries(decision.order.map(word =>
          [word, { en: old.explanations[word], it: old.explanationsIt?.[word] }])) }
        this.game.state.revealed = this.game.state.revealed?.map(({ word, positions }) =>
          ({ word, positions, explanations: this.ai!.decision!.explanations[word] }))
      }
      if (this.ai?.status === 'failed' && ![aiFailure, aiUnavailable].includes(this.ai.message ?? ''))
        this.ai.message = aiFailure
      this.syncPresence()
    })
  }

  async fetch(request: Request) {
    const url = new URL(request.url)
    const token = request.headers.get('Sec-WebSocket-Protocol') ?? ''
    if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(token))
      return new Response('Invalid session', { status: 400 })

    const pair = new WebSocketPair()
    const response = new Response(null, {
      status: 101, webSocket: pair[0], headers: { 'Sec-WebSocket-Protocol': token },
    })
    const reject = (message: string, collision = false) => {
      pair[1].accept()
      this.send(pair[1], { type: 'error', message, collision })
      pair[1].close(1000)
      return response
    }
    const mode = url.searchParams.get('mode')
    const name = url.searchParams.get('name')
    if (!validName(name) || !['create', 'join', 'resume'].includes(mode ?? ''))
      return reject('Invalid name or request.')

    // Expiration and creation share the same gate as the alarm.
    return this.ctx.blockConcurrencyWhile(async () => {
      if (this.game && this.expires <= Date.now()) await this.clearRoom()
      let id = this.identities.get(token)
      if (mode === 'create' && this.game && id !== this.game.state.players[0].id)
        return reject('Code already in use. Try again.', true)
      if (!this.game) {
        if (mode !== 'create') return reject(missing)
        if (samePlayerName(name, aiName))
          return reject('Choose a name other than GravitAI.')
        await this.ctx.storage.setAlarm(Date.now() + this.lifetime)
        this.game = new Game(name, deck)
        id = this.game.state.players[0].id
      } else if (!id) {
        if (mode !== 'join') return reject('Session no longer available.')
        if (samePlayerName(name, aiName))
          return reject('Choose a name other than GravitAI.')
        if (this.game.state.players.length >= maxPlayers) return reject('Room full.')
        try {
          id = this.game.join(name).id
        } catch (error) {
          return reject((error as Error).message)
        }
      }

      this.identities.set(token, id!)
      for (const previous of this.ctx.getWebSockets(id!)) {
        previous.serializeAttachment(null)
        previous.close(4001, 'Session replaced')
      }
      this.ctx.acceptWebSocket(pair[1], [id!])
      const language = url.searchParams.get('language')
      pair[1].serializeAttachment({ id, language: validLanguage(language) ? language : 'en', connected: Date.now(), windowStart: Date.now(), messages: 0 })
      this.publish()
      return response
    })
  }

  webSocketMessage(socket: WebSocket, raw: string | ArrayBuffer) {
    const session = socket.deserializeAttachment() as Session | null
    if (!session) return
    const { id } = session
    if (Date.now() - session.windowStart >= 10_000) {
      session.windowStart = Date.now()
      session.messages = 0
    }
    if (++session.messages > 40) return this.drop(socket, 1008)
    socket.serializeAttachment(session)
    if (this.expires <= Date.now()) return this.ctx.blockConcurrencyWhile(() => this.clearRoom())
    if (typeof raw !== 'string' || raw.length > 4096) {
      this.drop(socket, 1009)
      return
    }
    let message: unknown
    try { message = JSON.parse(raw) } catch { /* Invalid commands are rejected below. */ }
    if (!isRequest(message)) return this.send(socket, { type: 'notice', message: invalid })

    const game = this.game!
    this.syncPresence()
    const state = game.state
    if (!state.players.some(p => p.id === id && p.online)) return
    if (message.type === 'language') {
      socket.serializeAttachment({ ...session, language: message.language })
      return
    }
    if (message.type === 'leave') {
      if (id === state.players[0].id) return this.ctx.blockConcurrencyWhile(() => this.clearRoom())
      game.remove(id)
      this.drop(socket)
      return
    }

    if (message.type === 'submit') {
      if (!game.submit(id, message.roundId, message.order)) return
    } else if (message.type === 'reveal') {
      const aiMaster = state.players.some(p => p.id === state.master && p.ai)
      const actor = aiMaster && id === state.players[0].id ? state.master : id
      if (!game.reveal(actor, message.roundId, message.position, message.step)) return
      const last = state.revealed?.at(-1)
      if (last && this.ai?.round === state.roundId && this.ai.decision) {
        last.explanations = this.ai.decision.explanations[last.word]
      }
    } else {
      if (id !== state.players[0].id || message.roundId !== state.roundId)
        return this.send(socket, { type: 'notice', message: invalid })
      const bot = state.players.find(p => p.ai)
      switch (message.type) {
        case 'ai-add':
          if (state.phase !== 'lobby' || bot || state.players.length >= maxPlayers) return
          return this.addAI(socket, message.pin, game)
        case 'ai-remove':
          if (!bot || state.phase !== 'lobby') return
          game.remove(bot.id)
          break
        case 'ai-retry':
          if (!bot || state.phase !== 'sorting' || this.ai?.status !== 'failed' ||
            this.ai.attempt >= 2 || !enabled(this.env)) return
          this.queueAI(state.roundId, bot.id, this.ai.attempt + 1)
          break
        case 'ai-abandon':
          if (!bot || state.phase !== 'sorting' || bot.ready) return
          game.reset()
          game.remove(bot.id)
          this.ai = undefined
          break
        case 'configure':
          if (state.phase !== 'lobby') return
          if (message.permanentAI && !bot) return
          if (message.permanentAI !== undefined) state.permanentAI = message.permanentAI
          state.rounds = message.rounds
          state.cardCount = message.cardCount
          if (message.drawMode) state.drawMode = message.drawMode
          break
        case 'summary':
          if (state.phase !== 'results') return
          state.summaryShown = true
          break
        case 'next':
          if (state.phase === 'results' && !state.summaryShown) return
          if (bot && !enabled(this.env)) return this.send(socket, { type: 'notice', message: aiUnavailable })
          game.next()
          if (game.state === state) return
          this.ai = undefined
          if (bot) this.queueAI(game.state.roundId, bot.id, 1)
          break
        case 'reset':
          if (state.phase === 'lobby' || !(state.players.some(p => !p.online) ||
            (bot && !enabled(this.env) && state.phase === 'results' && state.summaryShown) ||
            (state.phase === 'results' && state.turn === state.rounds && state.summaryShown))) return
          game.reset()
          this.ai = undefined
          break
        case 'remove':
          if (state.players.some(p => p.id === message.id && p.online)) return
          game.remove(message.id)
          break
      }
    }
    this.publish()
  }

  webSocketClose(socket: WebSocket) {
    this.drop(socket)
  }

  webSocketError(socket: WebSocket) {
    this.drop(socket, 1011)
  }

  async alarm() {
    if (!this.game || this.expires <= Date.now()) {
      await this.ctx.blockConcurrencyWhile(() => this.clearRoom())
      return
    }

    const op = this.ai
    if (op?.status === 'running') {
      if (Date.now() < op.deadline!) await this.ctx.storage.setAlarm(op.deadline!)
      else this.failAI(op, aiFailure)
      return
    }
    if (op?.status !== 'queued') {
      await this.ctx.storage.setAlarm(this.expires)
      return
    }

    const state = this.game.state
    op.status = 'running'
    op.deadline = Date.now() + timeoutMs + 8_000
    // Commit the watchdog and the running marker before spending. A restarted
    // operation may have reached OpenAI and is never automatically replayed.
    void this.ctx.storage.setAlarm(op.deadline)
    this.publish()
    await this.ctx.storage.sync()
    if (!this.currentAI(op)) return

    let receipt
    try {
      receipt = await this.budget.reserve(`${op.round}:${op.player}:${op.attempt}`, this.env.AI_PRICING!)
    } catch {
      return this.failAI(op, aiUnavailable)
    }
    if (!receipt) return this.failAI(op, aiUnavailable)
    if (!this.currentAI(op)) return this.budget.cancel(receipt)

    const languages = this.syncPresence()
    const body = prepare({ poles: state.poles, words: state.words, languages }, this.env)
    if (!body) {
      // No request was sent. Release the reservation even if everyone disconnected.
      await this.budget.cancel(receipt)
      return this.failAI(op, aiUnavailable)
    }
    const { decision, input, output, outcome } = await infer(body, this.env.OPENAI_API_SECRET!, state.words, languages, this.providerFetch)
    // Settle even if the host abandoned this round. A lost settlement keeps
    // the original reservation in the deployment ledger.
    try {
      await this.budget.settle(receipt, input, output)
      if (receipt.acceptance) console.info('Gravito acceptance usage', {
        input, output, ceilingNanodollars: measuredCost(receipt.rates, input, output), valid: !!decision, outcome,
      })
    } catch { /* Reservation retained. */ }
    if (!this.currentAI(op)) return
    if (!decision) return this.failAI(op, aiFailure)

    if (!this.game!.submit(op.player, op.round, decision.order)) return this.failAI(op, aiFailure)
    op.decision = decision
    op.status = 'done'
    this.publish()
    await this.ctx.storage.setAlarm(this.expires)
  }

  protected providerFetch: typeof fetch = (input, init) => fetch(input, init)

  private currentAI(op: Operation) {
    return this.ai === op && this.game?.state.roundId === op.round &&
      this.game.state.phase === 'sorting' && op.status !== 'failed'
  }

  private failAI(op: Operation, message: string) {
    if (!this.currentAI(op)) return
    op.status = 'failed'
    op.message = message
    this.publish()
    void this.ctx.storage.setAlarm(this.expires)
  }

  private queueAI(round: string, player: string, attempt: number) {
    this.ai = { round, player, attempt, status: 'queued' }
    void this.ctx.storage.setAlarm(Date.now())
  }

  private async addAI(socket: WebSocket, pin: string, game: Game) {
    if (!enabled(this.env)) return this.send(socket, { type: 'notice', message: aiUnavailable })
    const state = game.state
    let allowed = false
    try { allowed = await this.budget.checkPin(this.ctx.id.toString(), pin) } catch { /* Fail closed. */ }
    if (!allowed) return this.send(socket, { type: 'notice', pinRejected: true, message: 'Invalid AI code or too many attempts. Try again in a few minutes.' })
    if (this.game !== game || game.state !== state || this.member(socket) !== state.players[0].id ||
      state.phase !== 'lobby' || state.players.length >= maxPlayers || state.players.some(p => p.ai)) return
    game.join(aiName).ai = true
    this.publish()
  }

  private member(socket: WebSocket) {
    return (socket.deserializeAttachment() as Session | null)?.id
  }

  private drop(socket: WebSocket, code = 1000) {
    const id = this.member(socket)
    if (!id) return
    socket.serializeAttachment(null)
    socket.close(code)
    if (this.game) this.publish()
  }

  private syncPresence() {
    const online = new Set<string>()
    const languages = new Set<Language>()
    for (const socket of this.ctx.getWebSockets()) {
      const member = socket.deserializeAttachment() as Session | null
      if (!member || socket.readyState !== WebSocket.OPEN) continue
      const seen = this.ctx.getWebSocketAutoResponseTimestamp(socket)?.getTime() ?? member.connected
      if (Date.now() - seen <= 120_000) {
        online.add(member.id)
        languages.add(member.language ?? 'en')
      } else {
        socket.serializeAttachment(null)
        socket.close(4000, 'Connection timed out')
      }
    }
    for (const player of this.game!.state.players) player.online = !!player.ai || online.has(player.id)
    return [...languages].sort()
  }

  private publish() {
    this.syncPresence()
    const game = this.game!
    const players = new Set(game.state.players.map(player => player.id))
    for (const [token, id] of this.identities) if (!players.has(id)) this.identities.delete(token)
    this.expires = Date.now() + this.lifetime
    // Storage output gates hold outgoing messages until the snapshot commits.
    void this.ctx.storage.put<SavedGame>('room', {
      game: game.snapshot(), identities: [...this.identities], expires: this.expires, ai: this.ai,
    })
    const aiAvailable = enabled(this.env)
    const aiStatus = this.ai?.status === 'failed' ? {
      state: 'failed' as const, canRetry: this.ai.attempt < 2 && aiAvailable, message: this.ai.message!,
    } : undefined
    const visible = JSON.stringify({ ...game.state, aiAvailable, aiStatus })
    // Only confirmed players see who is still sorting.
    const sorting = game.state.phase === 'sorting'
      ? JSON.stringify({ ...game.state, aiAvailable, players: game.state.players.map(p => ({ ...p, ready: false })) })
      : undefined
    const confirmed = new Set(game.state.players.filter(p => p.ready).map(p => p.id))
    for (const socket of this.ctx.getWebSockets()) {
      const me = this.member(socket)
      const state = sorting && me && !confirmed.has(me) ? sorting : visible
      if (me && players.has(me) && socket.readyState === WebSocket.OPEN)
        socket.send(`{"type":"state","me":${JSON.stringify(me)},"state":${state}}`)
    }
  }

  private async clearRoom() {
    for (const socket of this.ctx.getWebSockets()) {
      socket.serializeAttachment(null)
      this.send(socket, { type: 'error', message: 'The room has been closed.' })
      socket.close(1000)
    }
    this.game = undefined
    this.ai = undefined
    this.identities.clear()
    this.expires = 0
    await this.ctx.storage.deleteAlarm()
    await this.ctx.storage.deleteAll()
  }

  private send(socket: WebSocket, reply: Reply) {
    if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(reply))
  }
}
