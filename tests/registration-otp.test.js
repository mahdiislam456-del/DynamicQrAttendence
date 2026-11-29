import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createRequire } from 'node:module'

process.env.MONGODB_URI = 'mongodb://127.0.0.1:27018/student_profile_photo_test'
process.env.SMTP_HOST = ''

const { app, getOtpDeliveryResult } = createRequire(import.meta.url)('../server/index.js')

test('returns a dev registration code when SMTP is not configured', () => {
  const result = getOtpDeliveryResult({ mailer: null, code: '123456' })

  assert.equal(result.ok, true)
  assert.equal(result.devCode, '123456')
  assert.match(result.message, /development mode|local mode/i)
})

test('student registration requires an ID card and does not require a profile photo', async () => {
  const apiServer = app.listen(0, '127.0.0.1')
  await once(apiServer, 'listening')

  try {
    const baseUrl = `http://127.0.0.1:${apiServer.address().port}`
    const username = `student-photo-test-${Date.now()}`
    const registration = {
      name: 'Profile Photo Student',
      email: `${username}@example.com`,
      username,
      password: 'StudentPass123!',
      role: 'student',
      studentId: '123-456-789',
      department: 'CSE',
      batch: '2024',
      term: 'Autumn',
    }

    const missingIdCardResponse = await fetch(`${baseUrl}/api/auth/register/request-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(registration),
    })
    assert.equal(missingIdCardResponse.status, 400)

    const requestResponse = await fetch(`${baseUrl}/api/auth/register/request-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...registration, muIdCardUrl: 'data:image/png;base64,aGVsbG8=' }),
    })
    const challenge = await requestResponse.json()
    assert.equal(requestResponse.status, 200, JSON.stringify(challenge))
    assert.ok(challenge.devCode)

    const verifyResponse = await fetch(`${baseUrl}/api/auth/register/verify-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, role: 'student', code: challenge.devCode }),
    })
    const verification = await verifyResponse.json()
    assert.equal(verifyResponse.status, 201, JSON.stringify(verification))
    assert.equal(verification.user.isVerified, true)
    assert.equal(verification.user.profilePhotoUrl, null)
  } finally {
    await new Promise(resolve => apiServer.close(resolve))
  }
})
