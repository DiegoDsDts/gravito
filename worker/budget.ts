import { DurableObject } from 'cloudflare:workers'
import { enabled, measuredCost, pricing, type AISettings } from './ai'

const dailyLimit = 2_000_000_000
const acceptanceLimit = 5_000_000_000
const maxAcceptanceCalls = 3

type Day = {
  calls: number
  amount: number
  input: number
  output: number
}
interface Receipt {
  id: string
  day: string
  acceptance: boolean
  rates: NonNullable<ReturnType<typeof pricing>>
}

export class AIBudget extends DurableObject<AISettings> {
  private get sql() { return this.ctx.storage.sql }

  constructor(ctx: DurableObjectState, env: AISettings) {
    super(ctx, env)
    this.sql.exec(`CREATE TABLE IF NOT EXISTS ledger (
      day TEXT PRIMARY KEY, calls INTEGER DEFAULT 0, amount INTEGER DEFAULT 0,
      input INTEGER DEFAULT 0, output INTEGER DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS reservations (
      id TEXT PRIMARY KEY, day TEXT NOT NULL, acceptance INTEGER NOT NULL, settled INTEGER DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS pin_failures (room TEXT NOT NULL, time INTEGER NOT NULL);`)
  }

  private totals(day: string) {
    return this.sql.exec<Day>('SELECT calls, amount, input, output FROM ledger WHERE day = ?', day).toArray()[0]
      ?? { calls: 0, amount: 0, input: 0, output: 0 }
  }

  reserve(id: string, profile: string) {
    const rates = pricing(this.env)
    if (!enabled(this.env) || !rates || profile !== this.env.AI_PRICING) return
    const { reservation } = rates
    const day = new Date().toISOString().slice(0, 10)
    const acceptance = this.env.AI_ACCEPTANCE === 'true'
    return this.ctx.storage.transactionSync(() => {
      const current = this.totals(day)
      if (current.amount + reservation > dailyLimit) return
      if (acceptance) {
        const usage = this.totals('acceptance')
        if (usage.calls >= maxAcceptanceCalls || usage.amount + reservation > acceptanceLimit) return
      }
      // Retain receipts through the day boundary. Their operation IDs are unique.
      this.sql.exec("DELETE FROM reservations WHERE day < date(?, '-1 day')", day)
      const insert = this.sql.exec(
        'INSERT OR IGNORE INTO reservations(id, day, acceptance) VALUES (?, ?, ?)', id, day, +acceptance)
      if (!insert.rowsWritten) return
      for (const bucket of acceptance ? [day, 'acceptance'] : [day]) {
        this.sql.exec(`INSERT INTO ledger(day, calls, amount) VALUES (?, 1, ?)
          ON CONFLICT(day) DO UPDATE SET calls = calls + 1, amount = amount + excluded.amount`,
        bucket, reservation)
      }
      return { id, day, acceptance, rates }
    })
  }

  settle(receipt: Receipt, input: number | undefined, output: number | undefined) {
    const cost = measuredCost(receipt.rates, input, output)
    if (cost === undefined) return
    this.applyCost(receipt, cost, input!, output!)
  }

  cancel(receipt: Receipt) {
    this.applyCost(receipt, 0, 0, 0)
  }

  private applyCost(receipt: Receipt, cost: number, input: number, output: number) {
    this.ctx.storage.transactionSync(() => {
      const update = this.sql.exec(
        'UPDATE reservations SET settled = 1 WHERE id = ? AND day = ? AND acceptance = ? AND settled = 0',
        receipt.id, receipt.day, +receipt.acceptance)
      if (!update.rowsWritten) return
      for (const bucket of receipt.acceptance ? [receipt.day, 'acceptance'] : [receipt.day]) {
        this.sql.exec('UPDATE ledger SET amount = amount - ?, input = input + ?, output = output + ? WHERE day = ?',
          receipt.rates.reservation - cost, input, output, bucket)
      }
    })
  }

  checkPin(room: string, pin: string) {
    if (!enabled(this.env)) return false
    const now = Date.now()
    return this.ctx.storage.transactionSync(() => {
      this.sql.exec('DELETE FROM pin_failures WHERE time <= ?', now - 600_000)
      const counts = this.sql.exec<{ local: number, total: number }>(
        `SELECT count(*) FILTER (WHERE room = ?) AS local, count(*) AS total FROM pin_failures`, room).one()
      if (counts.local >= 5 || counts.total >= 30) return false
      const secret = this.env.GRAVITO_AI_ACCESS_PIN!
      if (pin.length === secret.length &&
        crypto.subtle.timingSafeEqual(new TextEncoder().encode(pin), new TextEncoder().encode(secret))) return true
      this.sql.exec('INSERT INTO pin_failures VALUES (?, ?)', room, now)
      return false
    })
  }
}
