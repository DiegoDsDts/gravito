import { compareNames } from '../src/scoring'
import { validCardCount, validAIPin, languageNames, type Explanations, type Language } from '../src/protocol'

export interface AISettings {
  AI_ENABLED?: string
  AI_MODEL?: string
  AI_PRICING?: string
  AI_ACCEPTANCE?: string
  OPENAI_API_SECRET?: string
  GRAVITO_AI_ACCESS_PIN?: string
}

export interface Decision {
  order: string[]
  explanations: Record<string, Explanations>
}

export interface RoundInput {
  poles: [string, string]
  words: string[]
  languages: Language[]
}

const defaultModel = 'gpt-6-luna'
const maxBodyBytes = 4096
const maxInputTokens = 8192
const maxOutputTokens = 1024
export const timeoutMs = 12_000

// Explicit operator-verified upper rates in nanodollars/token. Never reuse
// another model's prices, including during a rolling deployment.
export function pricing(settings: AISettings) {
  const model = settings.AI_MODEL ?? defaultModel
  const match = /^([a-zA-Z0-9._-]+):([1-9]\d*):([1-9]\d*)$/.exec(settings.AI_PRICING ?? '')
  if (!match || match[1] !== model) return
  const inputRate = Number(match[2])
  const outputRate = Number(match[3])
  const reservation = maxInputTokens * inputRate + maxOutputTokens * outputRate
  if (!Number.isSafeInteger(reservation)) return
  return { model, inputRate, outputRate, reservation }
}

export function enabled(settings: AISettings) {
  return settings.AI_ENABLED === 'true' && !!pricing(settings) &&
    !!settings.OPENAI_API_SECRET?.trim() && validAIPin(settings.GRAVITO_AI_ACCESS_PIN) &&
    ['true', 'false'].includes(settings.AI_ACCEPTANCE ?? '')
}

function instructions(count: number) {
  return `Arrange the ${count} supplied words along a spectrum between
two poles, using intuitive, imaginative human associations.

The first word must have the strongest relative association
with the first pole. The last must have the strongest relative
association with the second pole.

Consider all words together. Compare their associations
relative to one another before deciding their order.

Look beyond literal meanings and semantic similarity.
Consider everyday situations, emotions, memories, metaphors,
symbolism, cultural references and imagined scenarios.

When a direct connection is weak, find a plausible,
creative indirect association. Prefer insightful connections
that feel natural once explained.

The strongest associations belong near the corresponding
ends. Words with more balanced associations belong nearer
the middle.

For each word, express the association that determined
its placement in a natural, self-contained sentence.

Let the association itself make the direction of the
placement understandable.

Focus on the dominant association. Mention both poles
only when their interplay is genuinely meaningful.

Do not explain why a word was not placed closer to a pole.
Do not justify its numerical rank or compare it explicitly
with other words.

Never use the absence of an association as an explanation.
Avoid definitions, generic observations and forced connections.

Before responding, check that the explanations support
the overall ordering. If two words could exchange positions
and their explanations would support the order better,
reconsider their placement.

The input words are alphabetical. Ignore their input order.
Use every word exactly once, preserving its original spelling.

Provide each explanation in every requested language,
using at most 20 words per language.
All language versions must convey the same reasoning.`
}

function strictObject(properties: Record<string, unknown>) {
  return { type: 'object', additionalProperties: false, required: Object.keys(properties), properties }
}

export function prepare(input: RoundInput, settings: AISettings) {
  const { poles, languages } = input
  const words = [...input.words].sort(compareNames)
  if (!enabled(settings) || !validCardCount(words.length) || new Set(words).size !== words.length ||
      !languages.length || new Set(languages).size !== languages.length) return
  const schema = strictObject({
    placements: {
      type: 'array', minItems: words.length, maxItems: words.length,
      items: strictObject({
        word: { type: 'string', enum: words },
        explanations: strictObject(Object.fromEntries(languages.map(code => [code, { type: 'string' }]))),
      }),
    },
  })
  const body = JSON.stringify({
    model: settings.AI_MODEL ?? defaultModel, instructions: instructions(words.length), store: false, service_tier: 'default',
    reasoning: { effort: 'none' }, max_output_tokens: Math.min(maxOutputTokens, 64 + words.length * (20 + 44 * languages.length)),
    input: `First pole: ${poles[0]}
Last pole: ${poles[1]}
Words: ${words.join(', ')}
Languages: ${languages.map(code => languageNames[code]).join(', ')}`,
    text: { format: { type: 'json_schema', name: 'associations', strict: true, schema } },
  })
  // Tokenizer byte fallback bounds the supplied text; reserve another 4096 tokens
  // for framing and structured-output processing.
  if (new TextEncoder().encode(body).byteLength <= maxBodyBytes) return body
}

interface ProviderResponse {
  status?: string
  output?: { type: string, role?: string, content?: { type: string, text?: string }[] }[]
  usage?: { input_tokens: number, output_tokens: number }
}

function shortExplanation(value: unknown) {
  if (typeof value !== 'string') return
  const text = value.trim()
  if (text && text.length <= 200 && text.split(/\s+/).length <= 20 && !/[\x00-\x1f\x7f]/.test(text)) return text
}

export function validate(text: string, words: string[], languages: Language[]): Decision | undefined {
  let payload: { placements?: { word: string, explanations: Explanations }[] } | null
  try { payload = JSON.parse(text) } catch { return }
  if (!Array.isArray(payload?.placements) || payload.placements.length !== words.length ||
      Object.keys(payload).length !== 1 || !validCardCount(words.length) || !languages.length) return
  const order: string[] = []
  const explanations: Decision['explanations'] = Object.create(null)
  for (const item of payload.placements) {
    if (!item || Object.keys(item).length !== 2 || !words.includes(item.word) || order.includes(item.word)) return
    const versions = item.explanations
    if (!versions || Object.keys(versions).length !== languages.length) return
    const checked: Explanations = {}
    for (const code of languages) {
      const value = shortExplanation(versions[code])
      if (!value) return
      checked[code] = value
    }
    order.push(item.word)
    explanations[item.word] = checked
  }
  return { order, explanations }
}

export async function infer(
  body: string, key: string, words: string[], languages: Language[], request: typeof fetch,
): Promise<{ decision?: Decision, input?: number, output?: number, outcome: string }> {
  try {
    const response = await request('https://api.openai.com/v1/responses', {
      method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(timeoutMs),
      headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' }, body,
    })
    if (!response.ok) {
      const failure = await response.json().catch(() => undefined) as
        { error?: { code?: string, param?: string } } | undefined
      const error = failure?.error
      const codes = ['insufficient_quota', 'rate_limit_exceeded', 'invalid_api_key', 'model_not_found',
        'unsupported_parameter', 'unsupported_value', 'invalid_json_schema', 'unsupported_country_region_territory']
      const params = ['model', 'text.format.schema', 'max_output_tokens', 'service_tier', 'reasoning.effort', 'input']
      const code = error?.code && codes.includes(error.code) ? error.code : 'rejected'
      const param = error?.param && params.includes(error.param) ? ' ' + error.param : ''
      return { outcome: `HTTP ${response.status} ${code}${param}` }
    }
    const data = await response.json() as ProviderResponse
    const content = data.status === 'completed' && Array.isArray(data.output)
      ? data.output.find(item => item.type === 'message' && item.role === 'assistant')?.content
      : undefined
    const text = Array.isArray(content) && content.length === 1 && content[0].type === 'output_text'
      ? content[0].text : undefined
    return {
      decision: typeof text === 'string' ? validate(text, words, languages) : undefined,
      input: data.usage?.input_tokens, output: data.usage?.output_tokens,
      outcome: data.status === 'completed' ? 'completed' : 'incomplete',
    }
  } catch (error) {
    return { outcome: error instanceof Error && error.name === 'TimeoutError' ? 'timeout' : 'transport' }
  }
}

export function measuredCost(
  { inputRate, outputRate }: { inputRate: number, outputRate: number },
  input: number | undefined, output: number | undefined) {
  if (input === undefined || output === undefined || !Number.isInteger(input) || !Number.isInteger(output) ||
    input < 1 || input > maxInputTokens || output < 0 || output > maxOutputTokens) return
  return input * inputRate + output * outputRate
}
