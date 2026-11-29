import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { createRequire } from 'node:module'

function closeServer(server) {
  return new Promise(resolve => server.close(resolve))
}

test('requires HOD approval for verified teachers and keeps student enrollment separate', async () => {
  process.env.MONGODB_URI = 'mongodb://127.0.0.1:27018/dept_head_registration_test'
  process.env.SMTP_HOST = ''
  process.env.AUTHORIZED_ADMIN_EMAILS = ''

  const forwardedForms = []
  const ocrServer = createServer((request, response) => {
    const chunks = []
    request.on('data', chunk => chunks.push(chunk))
    request.on('end', () => {
      forwardedForms.push(Buffer.concat(chunks).toString('latin1'))
      response.writeHead(200, { 'Content-Type': 'application/json' })
      response.end(JSON.stringify({ status: 'SUCCESS', verified_department: 'CSE' }))
    })
  })
  ocrServer.listen(0, '127.0.0.1')
  await once(ocrServer, 'listening')
  process.env.OCR_SERVICE_URL = `http://127.0.0.1:${ocrServer.address().port}`

  const require = createRequire(import.meta.url)
  const { app, createAuthToken } = require('../server/index.js')
  const apiServer = app.listen(0, '127.0.0.1')
  await once(apiServer, 'listening')

  try {
    const baseUrl = `http://127.0.0.1:${apiServer.address().port}`
    const authorityLogin = await fetch(`${baseUrl}/api/auth/admin-login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'authority', password: 'authority123' }),
    })
    assert.equal(authorityLogin.status, 200)
    const authorityToken = (await authorityLogin.json()).token

    const username = `hod-test-${Date.now()}`
    const password = 'Password123!'
    const registration = await fetch(`${baseUrl}/api/auth/register/request-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Test Department Head',
        email: `${username}@metrouni.edu.bd`,
        username,
        userId: 'MU-HOD-789',
        password,
        role: 'deptHead',
        department: 'CSE',
        muIdCardUrl: 'data:image/png;base64,aGVsbG8=',
      }),
    })
    const challenge = await registration.json()
    assert.equal(registration.status, 200, JSON.stringify(challenge))
    assert.ok(challenge.devCode)

    const verificationResponse = await fetch(`${baseUrl}/api/auth/register/verify-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, role: 'deptHead', code: challenge.devCode }),
    })
    const verification = await verificationResponse.json()
    assert.equal(verificationResponse.status, 201, JSON.stringify(verification))
    assert.equal(verification.user.userId, 'mu-hod-789')
    assert.equal(verification.user.isApproved, true)
    assert.equal(verification.user.approvalStatus, 'approved')
    assert.equal(verification.user.muIdCardUrl, undefined)
    assert.match(forwardedForms[0], /name="selected_dept"[\s\S]*?CSE/)
    assert.match(forwardedForms[0], /name="staff_id"[\s\S]*?mu-hod-789/)

    const teacherUsername = `teacher-test-${Date.now()}`
    const teacherRegistration = await fetch(`${baseUrl}/api/auth/register/request-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Test Teacher',
        email: `${teacherUsername}@metrouni.edu.bd`,
        username: teacherUsername,
        userId: 'MU-TEACHER-456',
        password,
        role: 'teacher',
        department: 'CSE',
        designation: 'Lecturer',
        muIdCardUrl: 'data:image/png;base64,aGVsbG8=',
      }),
    })
    const teacherChallenge = await teacherRegistration.json()
    assert.equal(teacherRegistration.status, 200, JSON.stringify(teacherChallenge))

    const teacherVerificationResponse = await fetch(`${baseUrl}/api/auth/register/verify-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: teacherUsername, role: 'teacher', code: teacherChallenge.devCode }),
    })
    const teacherVerification = await teacherVerificationResponse.json()
    assert.equal(teacherVerificationResponse.status, 201, JSON.stringify(teacherVerification))
    assert.equal(teacherVerification.user.userId, 'mu-teacher-456')
    assert.equal(teacherVerification.user.isApproved, false)
    assert.equal(teacherVerification.user.approvalStatus, 'pending')
    assert.equal(teacherVerification.user.muIdCardUrl, undefined)
    assert.match(forwardedForms[1], /name="staff_id"[\s\S]*?mu-teacher-456/)

    const teacherLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: teacherUsername, password }),
    })
    assert.equal(teacherLogin.status, 403)

    const directTeacher = await fetch(`${baseUrl}/api/auth/register-teacher`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Direct Test Teacher',
        email: `direct-teacher-${Date.now()}@metrouni.edu.bd`,
        password,
        userId: 'MU-TEACHER-999',
        department: 'CSE',
        muIdCardUrl: 'data:image/png;base64,aGVsbG8=',
      }),
    })
    const directTeacherResult = await directTeacher.json()
    assert.equal(directTeacher.status, 201, JSON.stringify(directTeacherResult))
    assert.equal(directTeacherResult.user.userId, 'mu-teacher-999')
    assert.equal(directTeacherResult.user.isApproved, false)
    assert.equal(directTeacherResult.user.muIdCardUrl, undefined)
    assert.match(forwardedForms[2], /name="staff_id"[\s\S]*?mu-teacher-999/)

    const cseHeadToken = createAuthToken({ _id: 'test-cse-head', role: 'deptHead', department: 'CSE' })
    const cseRequestsResponse = await fetch(`${baseUrl}/api/dept-head/pending-requests`, {
      headers: { Authorization: `Bearer ${cseHeadToken}` },
    })
    const cseRequests = await cseRequestsResponse.json()
    assert.equal(cseRequestsResponse.status, 200)
    assert.equal(cseRequests.department, 'CSE')
    assert.equal(cseRequests.pendingRequests.length, 2)
    const directRequest = cseRequests.pendingRequests.find(request => request.userId === 'mu-teacher-999')
    assert.ok(directRequest)
    assert.match(directRequest.email, /^direct-teacher-[0-9]+@metrouni\.edu\.bd$/)
    assert.equal(directRequest.idCardImage, 'data:image/png;base64,aGVsbG8=')

    const hodEnrollmentReview = await fetch(`${baseUrl}/api/enrollment/review`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${cseHeadToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ enrollmentId: 'not-a-course-request', action: 'approve' }),
    })
    assert.equal(hodEnrollmentReview.status, 403)

    const otherDepartmentToken = createAuthToken({ _id: 'test-eee-head', role: 'deptHead', department: 'EEE' })
    const otherDepartmentResponse = await fetch(`${baseUrl}/api/dept-head/pending-requests`, {
      headers: { Authorization: `Bearer ${otherDepartmentToken}` },
    })
    const otherDepartmentRequests = await otherDepartmentResponse.json()
    assert.equal(otherDepartmentResponse.status, 200)
    assert.equal(otherDepartmentRequests.department, 'EEE')
    assert.equal(otherDepartmentRequests.pendingRequests.length, 0)

    const studentUsername = `student-test-${Date.now()}`
    const studentRegistration = await fetch(`${baseUrl}/api/auth/register/request-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Test Student',
        email: `${studentUsername}@example.com`,
        username: studentUsername,
        password,
        role: 'student',
        studentId: '123-456-789',
        department: 'CSE',
        batch: '2024',
        muIdCardUrl: 'data:image/png;base64,aGVsbG8=',
      }),
    })
    const studentChallenge = await studentRegistration.json()
    assert.equal(studentRegistration.status, 200, JSON.stringify(studentChallenge))
    const studentVerification = await fetch(`${baseUrl}/api/auth/register/verify-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: studentUsername, role: 'student', code: studentChallenge.devCode }),
    })
    assert.equal(studentVerification.status, 201)

    const managedUsersResponse = await fetch(`${baseUrl}/api/admin/users`, {
      headers: { Authorization: `Bearer ${authorityToken}` },
    })
    const managedUsers = await managedUsersResponse.json()
    assert.equal(managedUsersResponse.status, 200)
    assert.ok(managedUsers.users.some(user => user.role === 'student' && user.username === studentUsername))
    assert.ok(managedUsers.users.some(user => user.role === 'teacher' && user.username === teacherUsername))
    assert.ok(managedUsers.users.some(user => user.role === 'deptHead' && user.username === username))
    assert.ok(managedUsers.users.every(user => !('passwordHash' in user) && !('muIdCardUrl' in user) && !('profilePhotoUrl' in user)))

    const approvalResponse = await fetch(`${baseUrl}/api/dept-head/approve-teacher/${encodeURIComponent(directRequest.id)}`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${cseHeadToken}` },
    })
    assert.equal(approvalResponse.status, 200)
    const approvedTeacherLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: directTeacherResult.user.username, password }),
    })
    assert.equal(approvedTeacherLogin.status, 200)

    const removeTeacherResponse = await fetch(`${baseUrl}/api/admin/users/${encodeURIComponent(directTeacherResult.user.id)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${authorityToken}` },
    })
    assert.equal(removeTeacherResponse.status, 200)
    const usersAfterRemovalResponse = await fetch(`${baseUrl}/api/admin/users`, {
      headers: { Authorization: `Bearer ${authorityToken}` },
    })
    const usersAfterRemoval = await usersAfterRemovalResponse.json()
    assert.equal(usersAfterRemovalResponse.status, 200)
    assert.ok(!usersAfterRemoval.users.some(user => user.username === directTeacherResult.user.username))

  } finally {
    await Promise.all([closeServer(apiServer), closeServer(ocrServer)])
  }
})