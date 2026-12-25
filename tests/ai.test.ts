import assert from 'node:assert/strict'
import test from 'node:test'
import { enabled, measuredCost, prepare, pricing, validate, type AISettings } from '../worker/ai'

const settings: AISettings = {
  AI_ENABLED: 'true', AI_ACCEPTANCE: 'false', AI_PRICING: 'gpt-6-luna:125:500',
  OPENAI_API_SECRET: 'mock', GRAVITO_AI_ACCESS_PIN: '01234567',
}
const round = { poles: ['top', 'bottom'] as [string, string], words: [...'abcdefg'], languages: ['en', 'it'] as ('en' | 'it')[] }

test('AI is disabled without secrets or valid pricing for the selected model', () => {
  for (const overrides of [
    { AI_ENABLED: 'false' }, { OPENAI_API_SECRET: '' }, { GRAVITO_AI_ACCESS_PIN: 'abc' },
    { AI_MODEL: 'other' }, { AI_PRICING: undefined }, { AI_PRICING: 'gpt-6-luna:0:1' },
    { AI_PRICING: 'gpt-6-luna:10000000000000000:1' },
  ]) assert.equal(prepare(round, { ...settings, ...overrides }), undefined)
})

test('The model determines the request, reservation and measured cost', () => {
  assert.equal(enabled(settings), true)
  assert.equal(JSON.parse(prepare(round, settings)!).model, 'gpt-6-luna')
  const other = { ...settings, AI_MODEL: 'mock', AI_PRICING: 'mock:2:7' }
  assert.equal(JSON.parse(prepare(round, other)!).model, 'mock')
  const rates = pricing(other)!
  assert.equal(rates.reservation, 8192 * 2 + 1024 * 7)
  assert.equal(measuredCost(rates, 100, 30), 410)
  assert.equal(measuredCost(rates, 8193, 10), undefined)
  assert.equal(measuredCost(rates, 500, undefined), undefined)
})

test('Strict schema and plain text use sorted English words and requested languages only', () => {
  const words = [...round.words].reverse()
  const body = JSON.parse(prepare({ ...round, words, languages: ['it'] }, settings)!)
  assert.equal(body.input, 'First pole: top\nLast pole: bottom\nWords: a, b, c, d, e, f, g\nLanguages: Italian')
  assert.doesNotMatch(body.instructions, /gravito|master|game|player|score/i)
  assert.equal(body.reasoning.effort, 'none')
  assert.equal(body.text.format.strict, true)
  const { placements } = body.text.format.schema.properties
  assert.equal(placements.minItems, 7)
  assert.equal(placements.maxItems, 7)
  assert.deepEqual(placements.items.properties.word.enum, round.words)
  assert.deepEqual(placements.items.properties.explanations.required, ['it'])
  assert.equal(placements.items.properties.explanations.additionalProperties, false)
  assert.equal(prepare({ ...round, words: [...'abcdefa'] }, settings), undefined)
  assert.equal(prepare({ ...round, languages: [] }, settings), undefined)
})

test('Validate every word once and exactly the requested translations', () => {
  const placements = round.words.map(word => ({
    word, explanations: { en: 'English ' + word, it: 'Italiano ' + word },
  }))
  const check = () => validate(JSON.stringify({ placements }), round.words, round.languages)
  assert.deepEqual(check()?.order, round.words)
  assert.deepEqual(check()?.explanations.a, { en: 'English a', it: 'Italiano a' })
  assert.equal(validate(JSON.stringify({ placements }), round.words, ['it']), undefined)
  placements[0].word = 'b'
  assert.equal(check(), undefined)
  placements[0].word = 'A'
  assert.equal(check(), undefined)
  placements[0].word = 'a'
  for (const invalid of ['', ' ', 'a'.repeat(201), 'a\nb', 'a '.repeat(21)]) {
    placements[0].explanations.it = invalid
    assert.equal(check(), undefined)
  }
  placements.pop()
  assert.equal(check(), undefined)
})

test('Prompt, schema and response validation agree on the axis and number of words', () => {
  for (let count = 2; count <= 10; count++) {
    const words = [...'abcdefghij'].slice(0, count)
    const request = prepare({ ...round, words }, settings)
    if (count < 3 || count > 9) {
      assert.equal(request, undefined)
      continue
    }
    const body = JSON.parse(request!)
    assert.ok(body.instructions.includes(`Arrange the ${count} supplied words`))
    const schema = body.text.format.schema.properties.placements
    assert.equal(schema.minItems, count)
    assert.equal(schema.maxItems, count)
    const placements = words.map(word => ({ word, explanations: { en: 'Reason', it: 'Motivo' } }))
    assert.deepEqual(validate(JSON.stringify({ placements }), words, round.languages)?.order, words)
    placements.pop()
    assert.equal(validate(JSON.stringify({ placements }), words, round.languages), undefined)
  }
})
