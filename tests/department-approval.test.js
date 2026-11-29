import test from 'node:test'
import assert from 'node:assert/strict'

import server from '../server/index.js'

const { MU_DEPARTMENTS, getDeptHeadDepartment, getPendingTeacherFilter, canApproveTeacherInDepartment } = server

test('defines the nine canonical university department identifiers', () => {
  assert.deepEqual(MU_DEPARTMENTS, ['CSE', 'SWE', 'EEE', 'DS', 'BA', 'ECO', 'ENG', 'JMS', 'LAW'])
})

test('scopes pending teacher filters to the authenticated head department', () => {
  const head = { role: 'deptHead', department: 'CSE' }

  assert.equal(getDeptHeadDepartment(head), 'CSE')
  assert.deepEqual(getPendingTeacherFilter(getDeptHeadDepartment(head)), {
    role: 'teacher',
    department: 'CSE',
    isApproved: false,
    approvalStatus: { $ne: 'rejected' },
  })
  assert.equal(getDeptHeadDepartment({ role: 'teacher', department: 'CSE' }), null)
  assert.equal(getDeptHeadDepartment({ role: 'deptHead', department: 'Computer Science' }), null)
})

test('blocks approval of teachers outside the head department', () => {
  assert.equal(canApproveTeacherInDepartment({ role: 'teacher', department: 'CSE' }, 'CSE'), true)
  assert.equal(canApproveTeacherInDepartment({ role: 'teacher', department: 'EEE' }, 'CSE'), false)
  assert.equal(canApproveTeacherInDepartment({ role: 'student', department: 'CSE' }, 'CSE'), false)
})