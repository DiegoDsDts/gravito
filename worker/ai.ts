import { compareNames } from '../src/scoring'
import { validAIPin, languageNames, type Explanations, type Language } from '../src/protocol'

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
const maxOutputTokens = 768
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

const rules = `Rank the seven supplied words according to their relative
semantic and conceptual association with the two supplied poles.

The words are provided in alphabetical order, which carries
no semantic significance and must not influence the ranking.

Rank from the strongest relative association with the first
pole to the strongest relative association with the second pole.
Place words with balanced associations nearer the middle.

Use each word exactly once, preserving its original spelling.

For each word, explain its placement in each requested language,
using no more than 20 words per language.

Provide natural, self-contained explanations that directly
express the underlying associations. Avoid generic statements
and unnecessary introductory phrases.

For each word, all language versions must convey the same reasoning.`

function strictObject(properties: Record<string, unknown>) {
  return { type: 'object', additionalProperties: false, required: Object.keys(properties), properties }
}

export function prepare(input: RoundInput, settings: AISettings) {
  const { poles, languages } = input
  const words = [...input.words].sort(compareNames)
  if (!enabled(settings) || words.length !== 7 || new Set(words).size !== 7 ||
      !languages.length || new Set(languages).size !== languages.length) return
  const schema = strictObject({
    placements: {
      type: 'array', minItems: 7, maxItems: 7,
      items: strictObject({
        word: { type: 'string', enum: words },
        explanations: strictObject(Object.fromEntries(languages.map(code => [code, { type: 'string' }]))),
      }),
    },
  })
  const body = JSON.stringify({
    model: settings.AI_MODEL ?? defaultModel, instructions: rules, store: false, service_tier: 'default',
    reasoning: { effort: 'none' }, max_output_tokens: maxOutputTokens,
    input: `Poles: ${poles.join(', ')}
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
  if (!Array.isArray(payload?.placements) || payload.placements.length !== 7 ||
      Object.keys(payload).length !== 1 || words.length !== 7 || !languages.length) return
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
