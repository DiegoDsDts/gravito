import worker, { GameRoom as Room, AIBudget as Budget } from '../worker/index'

export class AIBudget extends Budget {
  constructor(...args: ConstructorParameters<typeof Budget>) {
    super(...args)
    this.ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS test_calls (id INTEGER PRIMARY KEY)')
  }

  async setMode(mode: string) { await this.ctx.storage.put('mode', mode) }

  async markCall() {
    const count = this.ctx.storage.sql.exec<{ n: number }>(
      'SELECT count(*) AS n FROM test_calls').one().n
    this.ctx.storage.sql.exec('INSERT INTO test_calls VALUES (?)', count + 1)
    return this.ctx.storage.get<string>('mode')
  }

  counters() {
    return {
      calls: this.ctx.storage.sql.exec<{ n: number }>('SELECT count(*) AS n FROM test_calls').one().n,
      ledger: this.ctx.storage.sql.exec('SELECT * FROM ledger ORDER BY day').toArray(),
    }
  }

  exhaustMoney() {
    this.ctx.storage.sql.exec("UPDATE ledger SET calls = 1, amount = 1999999999 WHERE day = date('now')")
  }

  seedCallCount() {
    this.ctx.storage.sql.exec("UPDATE ledger SET calls = 59 WHERE day = date('now')")
  }
}

export class GameRoom extends Room {
  override fetch(request: Request) {
    if (new URL(request.url).pathname.endsWith('/100009')) this.lifetime = 500
    return super.fetch(request)
  }

  protected override providerFetch: typeof fetch = async (url, init) => {
    const budget = this.env.AI_BUDGET.getByName('deployment') as unknown as DurableObjectStub<AIBudget>
    const mode = await budget.markCall()
    const body = JSON.parse(String(init?.body))
    const words: string[] = body.input.split('\n')[2].slice(7).split(', ')
    const languages: string[] = body.text.format.schema.properties.placements.items.properties.explanations.required
    if (url !== 'https://api.openai.com/v1/responses' || body.store !== false ||
      init?.redirect !== 'manual' || init?.signal === undefined ||
      !/^First pole: .+\nLast pole: .+\nWords: .+\nLanguages: .+$/.test(body.input) || words.length < 3 || words.length > 9 ||
      body.text.format.schema.properties.placements.maxItems !== words.length ||
      !body.instructions.includes(`Arrange the ${words.length} supplied words`))
      return new Response(null, { status: 400 })
    await new Promise(resolve => setTimeout(resolve, mode === 'slow' ? 3500 : 300))
    if (mode === 'outage') return new Response(null, { status: 503 })
    const placements = words.map(word => ({
      word: mode === 'invalid' ? words[0] : word,
      explanations: Object.fromEntries(languages.map(code =>
        [code, (code === 'it' ? 'Associazione di prova ' : 'Sample association ') + word])),
    })).reverse()
    return Response.json({
      status: 'completed', usage: { input_tokens: 300, output_tokens: 120 },
      output: [{ type: 'message', role: 'assistant', content: [
        { type: 'output_text', text: JSON.stringify({ placements }) },
      ] }],
    })
  }
}

export default {
  async fetch(request: Request, env: Parameters<typeof worker.fetch>[1]) {
    const path = new URL(request.url).pathname
    if (!path.startsWith('/api/test/')) return worker.fetch(request, env)
    const budget = env.AI_BUDGET.getByName('deployment') as unknown as DurableObjectStub<AIBudget>
    if (path === '/api/test/control') await budget.setMode(await request.text())
    if (path === '/api/test/money') await budget.exhaustMoney()
    if (path === '/api/test/exhaust') await budget.seedCallCount()
    return Response.json(await budget.counters())
  },
}
