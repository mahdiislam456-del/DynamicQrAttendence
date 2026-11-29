import test from 'node:test'
import assert from 'node:assert/strict'

import { getCheckins, resolveApiBaseUrl } from '../src/api.ts'

test('uses the local backend when running on localhost', () => {
  assert.equal(resolveApiBaseUrl('', 'http://localhost:5173'), 'http://localhost:3001')
})

test('uses the same-origin proxy when the app is served behind a tunnel', () => {
  assert.equal(resolveApiBaseUrl('', 'https://abc-123.loca.lt'), 'https://abc-123.loca.lt')
})

test('filters student check-in history to the signed-in student ID', () => {
  const records = [
    { token: 'own-checkin', time: 1, student: { studentId: '456-789-012' } },
    { token: 'other-checkin', time: 2, student: { studentId: '123-456-789' } },
  ]
  const previousStorage = globalThis.localStorage
  globalThis.localStorage = { getItem: key => key === 'qr-checkins' ? JSON.stringify(records) : null }

  try {
    assert.deepEqual(getCheckins('456-789-012').map(record => record.token), ['own-checkin'])
    assert.deepEqual(getCheckins('123-456-789').map(record => record.token), ['other-checkin'])
    assert.deepEqual(getCheckins('').map(record => record.token), [])
  } finally {
    if (previousStorage === undefined) delete globalThis.localStorage
    else globalThis.localStorage = previousStorage
  }
})
