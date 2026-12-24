import assert from 'node:assert/strict'
import test from 'node:test'
import { enabled, measuredCost, prepare, pricing, validate, type AISettings } from '../worker/ai'

const settings: AISettings = {
  AI_ENABLED: 'true', AI_ACCEPTANCE: 'false', AI_PRICING: 'gpt-6-luna:125:500',
  OPENAI_API_SECRET: 'mock', GRAVITO_AI_ACCESS_PIN: '01234567',
}
const round = { poles: ['top', 'bottom'] as [string, string], words: [...'abcdefg'], master: true }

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
  assert.equal(rates.reservation, 8192 * 2 + 768 * 7)
  assert.equal(measuredCost(rates, 100, 30), 410)
  assert.equal(measuredCost(rates, 8193, 10), undefined)
  assert.equal(measuredCost(rates, 500, undefined), undefined)
})

test('GravitAI validates both languages for all seven placements', () => {
  const placements = round.words.map((word, i) => ({
    id: 'w' + (i + 1), explanation: 'English ' + word, explanationIt: 'Italiano ' + word,
  }))
  const check = () => validate(JSON.stringify({ placements }), round.words)
  const decision = check()
  assert.deepEqual(decision?.order, round.words)
  assert.equal(decision?.explanations.a, 'English a')
  assert.equal(decision?.explanationsIt.a, 'Italiano a')
  for (const invalid of ['', ' ', 'a'.repeat(201), 'a\nb']) {
    placements[0].explanationIt = invalid
    assert.equal(check(), undefined)
  }
})
