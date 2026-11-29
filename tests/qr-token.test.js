import test from 'node:test'
import assert from 'node:assert/strict'

import { generateQrToken, isValidQrToken } from '../src/api.ts'

test('generateQrToken round-trips with hyphenated session IDs', () => {
  const now = 1_700_000_000_000
  const token = generateQrToken('cs-4821', 7, now)

  assert.equal(isValidQrToken(token, 'cs-4821', now), true)
  assert.equal(isValidQrToken(token, 'math-3210', now), false)
})
