import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createRequire } from 'node:module'

test('room locks are shared by room and can only be released by their class owner', async () => {
  const require = createRequire(import.meta.url)
  const { app } = require('../server/index.js')
  const apiServer = app.listen(0, '127.0.0.1')
  await once(apiServer, 'listening')

  try {
    const baseUrl = `http://127.0.0.1:${apiServer.address().port}`
    const room = `Test Hall ${Date.now()}`
    const owner = { room, sessionId: `class-${Date.now()}`, course: 'CS 4821', title: 'Advanced Algorithms', teacher: 'Dr. Elena Vasquez', locked: true }
    const lockResponse = await fetch(`${baseUrl}/api/room-locks`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(owner),
    })
    assert.equal(lockResponse.status, 200)
    assert.equal((await lockResponse.json()).roomLock.teacher, owner.teacher)

    const otherTeacherResponse = await fetch(`${baseUrl}/api/room-locks`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...owner, sessionId: 'another-class', course: 'MATH 3210', teacher: 'Prof. James Nakamura' }),
    })
    assert.equal(otherTeacherResponse.status, 409)

    const lookupResponse = await fetch(`${baseUrl}/api/room-locks?room=${encodeURIComponent(room.toUpperCase())}`)
    assert.equal((await lookupResponse.json()).roomLock.course, owner.course)

    const unauthorizedReleaseResponse = await fetch(`${baseUrl}/api/room-locks`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...owner, sessionId: 'another-class', teacher: 'Prof. James Nakamura', locked: false }),
    })
    assert.equal(unauthorizedReleaseResponse.status, 409)

    const releaseResponse = await fetch(`${baseUrl}/api/room-locks`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...owner, locked: false }),
    })
    assert.equal(releaseResponse.status, 200)
    assert.equal((await releaseResponse.json()).roomLock, null)
  } finally {
    await new Promise(resolve => apiServer.close(resolve))
  }
})