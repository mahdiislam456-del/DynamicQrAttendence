const QR_SECRET = 'campus-qr-v1'
export const QR_TTL_MS = 5000
const VITE_ENV = typeof import.meta !== 'undefined' && import.meta.env ? import.meta.env : {}

export function resolveApiBaseUrl(
  override = VITE_ENV.VITE_API_BASE_URL,
  currentOrigin = typeof window !== 'undefined' ? window.location.origin : '',
) {
  if (typeof override === 'string' && override.trim()) {
    return override.trim().replace(/\/+$/, '')
  }

  try {
    return new URL(currentOrigin).origin
  } catch {
    // Ignore malformed or missing origins and fall back to the proxy path.
  }

  return ''
}

export const API_BASE = resolveApiBaseUrl()

export async function requestRegistrationOtp(payload: { name: string; email: string; username: string; password: string; role: string; studentId?: string; userId?: string; department?: string; batch?: string; designation?: string; profilePhotoUrl?: string; muIdCardUrl?: string }) {
  let response: Response
  const controller = new AbortController()
  const timeout = window.setTimeout(() => controller.abort(), 15000)
  try {
    response = await fetch(`${API_BASE}/api/auth/register/request-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    })
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw new Error('Registration timed out. Check that the authentication server is running and try again.')
    }
    throw new Error('Authentication server is not running. Start it with: npm run server:start')
  } finally {
    window.clearTimeout(timeout)
  }
  const body = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(body.error || 'Unable to send registration code')
  return body
}

export async function verifyRegistrationOtp(username: string, role: string, code: string) {
  const controller = new AbortController()
  const timeout = window.setTimeout(() => controller.abort(), 30000)
  try {
    const response = await fetch(`${API_BASE}/api/auth/register/verify-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, role, code }),
      signal: controller.signal,
    })
    const body = await response.json().catch(() => ({}))
    if (!response.ok) throw new Error(body.error || 'Unable to verify registration code')
    return body
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw new Error('Registration verification timed out. Check your connection and try again.')
    }
    if (error instanceof TypeError) {
      throw new Error('Unable to reach the authentication server. Check your connection and try again.')
    }
    throw error
  } finally {
    window.clearTimeout(timeout)
  }
}

export async function loginTeacher(username: string, password: string) {
  const response = await fetch(`${API_BASE}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  })
  const body = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(body.message || body.error || 'Unable to sign in')
  if (body.user?.role !== 'teacher') throw new Error('This account is not a teacher account.')
  return body as { token: string; user: { department: string | null; name: string; email: string; username: string; designation?: string | null; batch?: string | null; role: 'teacher'; isApproved: boolean } }
}

export async function loginStudent(username: string, password: string) {
  const response = await fetch(`${API_BASE}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  })
  const body = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(body.message || body.error || 'Unable to sign in')
  if (body.user?.role !== 'student') throw new Error('This account is not a student account.')
  return body as { token: string; user: { name: string; email: string; username: string; studentId?: string; department?: string; batch?: string; role: 'student'; isVerified?: boolean } }
}

export async function loginDeptHead(username: string, password: string) {
  const response = await fetch(`${API_BASE}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  })
  const body = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(body.message || body.error || 'Unable to sign in')
  if (body.user?.role !== 'deptHead') throw new Error('This account is not a Head of Department account.')
  return body as { token: string; user: { department: string; name: string; role: 'deptHead' } }
}

export async function requestAuthorityLoginOtp(username: string) {
  const response = await fetch(`${API_BASE}/api/auth/admin/request-otp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username }),
  })
  const body = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(body.message || body.error || 'Unable to send authority sign-in code')
  return body as { ok: boolean; message: string; devCode?: string }
}

export async function verifyAuthorityLoginOtp(username: string, code: string) {
  const controller = new AbortController()
  const timeout = window.setTimeout(() => controller.abort(), 30000)
  try {
    const response = await fetch(`${API_BASE}/api/auth/admin/verify-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, code }),
      signal: controller.signal,
    })
    const body = await response.json().catch(() => ({}))
    if (!response.ok) throw new Error(body.message || body.error || 'Unable to verify authority sign-in code')
    return body as { token: string; user: { name: string; email: string; role: 'admin' } }
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw new Error('Authority verification timed out. Check your connection and try again.')
    if (error instanceof TypeError) throw new Error('Unable to reach the authentication server. Check your connection and try again.')
    throw error
  } finally {
    window.clearTimeout(timeout)
  }
}

export async function loginAuthority(username: string, password: string) {
  const response = await fetch(`${API_BASE}/api/auth/admin-login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  })
  const body = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(body.message || body.error || 'Unable to sign in')
  if (body.user?.role !== 'admin') throw new Error('This account is not an Authority account.')
  return body as { token: string; user: { name: string; email: string; role: 'admin' } }
}

export type ManagedUser = {
  id: string
  name: string
  email: string
  username: string
  userId: string | null
  role: 'student' | 'teacher' | 'deptHead'
  studentId: string | null
  department: string | null
  term: string | null
  year: number | null
  batch: string | null
  designation: string | null
  isVerified: boolean
  isApproved: boolean
  createdAt: string | null
}

export async function askUniversityAssistant(token: string, question: string) {
  if (!token) throw new Error('Your student session expired. Sign out and sign in again.')
  const controller = new AbortController()
  const timeout = window.setTimeout(() => controller.abort(), 30000)
  let response: Response
  try {
    response = await fetch(`${API_BASE}/api/student/university-assistant`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify({ question }),
      signal: controller.signal,
    })
  } catch (error: any) {
    if (error?.name === 'AbortError') throw new Error('The university assistant timed out. Please try again.')
    throw new Error(`Cannot reach the university assistant server at ${API_BASE || window.location.origin}.`)
  } finally {
    window.clearTimeout(timeout)
  }
  const body = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(body.message || body.error || 'Unable to answer the university question')
  return body as { answer: string; sources: string[] }
}

export async function fetchManagedUsers(token: string) {
  const response = await fetch(`${API_BASE}/api/admin/users`, {
    headers: { Authorization: 'Bearer ' + token },
  })
  const body = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(body.message || body.error || 'Unable to load accounts')
  return body as { users: ManagedUser[] }
}

export async function fetchTeacherStudents(token: string) {
  const response = await fetch(`${API_BASE}/api/teacher/students`, {
    headers: { Authorization: 'Bearer ' + token },
  })
  const body = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(body.message || body.error || 'Unable to load students')
  return body as { students: ManagedUser[] }
}

export async function removeManagedUser(token: string, userId: string) {
  const response = await fetch(`${API_BASE}/api/admin/users/${encodeURIComponent(userId)}`, {
    method: 'DELETE',
    headers: { Authorization: 'Bearer ' + token },
  })
  const body = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(body.message || body.error || 'Unable to remove account')
  return body as { ok: true; deletedId: string }
}

export async function fetchDeptHeadPendingRequests(token: string) {
  const response = await fetch(`${API_BASE}/api/dept-head/pending-requests`, {
    headers: { Authorization: 'Bearer ' + token },
  })
  const body = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(body.message || body.error || 'Unable to load pending requests')
  return body as { department: string; pendingRequests: { id: string; name: string; email: string; username: string; userId: string | null; department: string; designation: string | null; idCardImage: string | null; createdAt: string | null }[] }
}

export async function fetchDeptHeadDecisionHistory(token: string) {
  const response = await fetch(`${API_BASE}/api/dept-head/decision-history`, {
    headers: { Authorization: 'Bearer ' + token },
  })
  const body = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(body.message || body.error || 'Unable to load decision history')
  return body as { department: string; history: { id: string; department: string; teacherId: string; teacherName: string; teacherEmail: string; teacherUsername: string; teacherUserId: string | null; designation: string | null; decision: 'approved' | 'rejected'; decidedAt: string | null }[] }
}

export async function approveDeptHeadTeacher(token: string, teacherId: string) {
  const response = await fetch(`${API_BASE}/api/dept-head/approve-teacher/${encodeURIComponent(teacherId)}`, {
    method: 'PUT',
    headers: { Authorization: 'Bearer ' + token },
  })
  const body = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(body.message || body.error || 'Unable to approve teacher')
  return body as { message: string }
}

export async function rejectDeptHeadTeacher(token: string, teacherId: string) {
  const response = await fetch(`${API_BASE}/api/dept-head/reject-teacher/${encodeURIComponent(teacherId)}`, {
    method: 'PUT',
    headers: { Authorization: 'Bearer ' + token },
  })
  const body = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(body.message || body.error || 'Unable to reject teacher')
  return body as { message: string }
}

export type RoomLock = {
  room: string
  sessionId: string
  course: string
  title: string
  teacher: string
  lockedAt: string
}

export async function fetchRoomLock(room: string) {
  const response = await fetch(`${API_BASE}/api/room-locks?room=${encodeURIComponent(room)}`)
  const body = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(body.error || 'Unable to check room availability')
  return (body.roomLock || null) as RoomLock | null
}

export async function updateRoomLock(payload: Omit<RoomLock, 'lockedAt'> & { locked: boolean }) {
  const response = await fetch(`${API_BASE}/api/room-locks`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
  const body = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(body.error || 'Unable to update room lock')
  return (body.roomLock || null) as RoomLock | null
}

export function hashTokenPayload(value: string) {
  let hash = 2166136261
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return (hash >>> 0).toString(36).toUpperCase().padStart(8, '0')
}

export function generateQrToken(sessionId: string, rotation: number, now = Date.now()) {
  const slot = Math.floor(now / QR_TTL_MS)
  const teacherKey = hashTokenPayload(sessionId)
  const courseKey = hashTokenPayload(sessionId)
  const payload = `${sessionId}|${teacherKey}|${courseKey}|${rotation}|${slot}|${QR_SECRET}`
  const sig = hashTokenPayload(payload)
  return `QR-${sessionId}-${teacherKey}-${courseKey}-${rotation}-${slot}-${sig}`
}

export function isValidQrToken(token: string, expectedSessionId?: string, now = Date.now()) {
  const parts = token.split('-')
  if (parts[0] !== 'QR' || parts.length < 7) return false

  const signature = parts.at(-1)
  const slotStr = parts.at(-2)
  const rotationStr = parts.at(-3)
  const courseKey = parts.at(-4)
  const teacherKey = parts.at(-5)
  const sessionId = parts.slice(1, -5).join('-')

  if (!sessionId || !teacherKey || !courseKey || !rotationStr || !slotStr || !signature) return false
  if (expectedSessionId && sessionId !== expectedSessionId) return false

  const isOfflineToken = rotationStr === 'OFFLINE'
  const rotation = Number(rotationStr)
  const slot = Number(slotStr)
  const currentSlot = Math.floor(now / QR_TTL_MS)

  if (isOfflineToken) {
    const expectedSignature = hashTokenPayload(`${sessionId}|${teacherKey}|${courseKey}|OFFLINE|${slotStr}|campus-qr-v1`)
    return signature === expectedSignature && Number.isFinite(slot) && now <= slot
  }

  if (!Number.isFinite(rotation) || !Number.isFinite(slot)) return false
  const expectedSignature = hashTokenPayload(`${sessionId}|${teacherKey}|${courseKey}|${rotation}|${slot}|${QR_SECRET}`)
  if (signature !== expectedSignature) return false

  return currentSlot === slot
}

export function normalizeStudentId(value: string) {
  return String(value ?? '').trim().toUpperCase()
}

export const MU_CAMPUS = { latitude: 24.9080, longitude: 91.9566, radiusMeters: 300, location: 'Bateshwar, Sylhet-3104' }

function getCurrentPosition(): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error('Location services are not available in this browser.'))
    navigator.geolocation.getCurrentPosition(resolve, () => reject(new Error('Location permission is required to mark attendance.')), { enableHighAccuracy: true, timeout: 8000, maximumAge: 30000 })
  })
}

export function getDeviceId() {
  if (typeof window === 'undefined') return 'server-device'
  const key = 'qr-attendance-device-id'
  let id = window.localStorage.getItem(key)
  if (!id) {
    id = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `device-${Date.now()}-${Math.random().toString(16).slice(2)}`
    window.localStorage.setItem(key, id)
  }
  return id
}

export function registerDeviceCheckin() {
  if (typeof window === 'undefined') return { ok: true }
  const deviceId = getDeviceId()
  const key = `qr-device-scan:${deviceId}`
  const now = Date.now()
  const last = Number(window.localStorage.getItem(key) || '0')

  if (now - last < 60000) {
    return { ok: false, reason: 'This device has already scanned within the last minute.' }
  }

  window.localStorage.setItem(key, String(now))
  return { ok: true, deviceId }
}

const OFFLINE_QUEUE_KEY = 'qr-offline-checkins'

export function getOfflineQueue() {
  if (typeof window === 'undefined') return []
  try {
    return JSON.parse(localStorage.getItem(OFFLINE_QUEUE_KEY) || '[]')
  } catch {
    return []
  }
}

export function enqueueOfflineScan(token: string) {
  if (typeof window === 'undefined') return null
  const queue = getOfflineQueue()
  const entry = { token, time: Date.now(), deviceId: getDeviceId(), queued: true }
  queue.unshift(entry)
  localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(queue.slice(0, 50)))
  return entry
}

export async function syncOfflineQueue() {
  if (typeof window === 'undefined' || !navigator.onLine) return { synced: 0, pending: getOfflineQueue().length }

  const queue = getOfflineQueue()
  if (!queue.length) return { synced: 0, pending: 0 }

  const remaining: any[] = []
  let synced = 0

  for (const item of queue) {
    try {
      const resp = await fetch(`${API_BASE}/api/checkin`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: item.token, time: item.time, deviceId: item.deviceId }),
      })
      if (!resp.ok) throw new Error(`status:${resp.status}`)
      synced += 1
    } catch {
      remaining.push(item)
    }
  }

  if (remaining.length !== queue.length) {
    localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(remaining.slice(0, 50)))
  }

  return { synced, pending: remaining.length }
}

export async function submitCheckin(token: string, student?: { username: string; name: string; studentId: string; email: string }) {
  if (!isValidQrToken(token)) {
    return { ok: false, error: 'QR token expired or invalid' }
  }

  const deviceCheck = registerDeviceCheckin()
  if (!deviceCheck.ok) {
    return { ok: false, error: deviceCheck.reason || 'Device is already active' }
  }

  const key = 'qr-checkins'
  const now = Date.now()
  let position: GeolocationPosition
  try {
    position = await getCurrentPosition()
  } catch (error: any) {
    return { ok: false, error: error?.message || 'Location permission is required to mark attendance.' }
  }
  const entry = { token, time: now, deviceId: deviceCheck.deviceId, student, latitude: position.coords.latitude, longitude: position.coords.longitude }
  const tokenParts = token.split('-')
  const sessionId = tokenParts.length >= 7 ? tokenParts.slice(1, -5).join('-') : ''
  const dailyKey = student?.studentId && sessionId
    ? `qr-attendance:${student.studentId.trim().toUpperCase()}:${sessionId}:${new Date(now).toISOString().slice(0, 10)}`
    : ''
  if (dailyKey && localStorage.getItem(dailyKey)) {
    return { ok: false, error: 'Attendance already recorded for this course today.' }
  }

  try {
    const resp = await fetch(`${API_BASE}/api/checkin`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(entry)
    })
    const json = await resp.json()
    if (!resp.ok) {
      const error = typeof json?.error === 'string' ? json.error : `status:${resp.status}`
      return { ok: false, error }
    }
    if (json && json.student) entry['student'] = json.student
    try {
      const raw = localStorage.getItem(key)
      const arr = raw ? JSON.parse(raw) : []
      arr.unshift(entry)
      localStorage.setItem(key, JSON.stringify(arr.slice(0, 200)))
      window.dispatchEvent(new CustomEvent('qr:checked-in', { detail: entry }))
    } catch {}
    if (dailyKey) localStorage.setItem(dailyKey, '1')
    return { ok: true, entry }
  } catch {
    const queued = enqueueOfflineScan(token)
    try {
      const raw = localStorage.getItem(key)
      const arr = raw ? JSON.parse(raw) : []
      arr.unshift({ ...entry, queued: true })
      localStorage.setItem(key, JSON.stringify(arr.slice(0, 200)))
    } catch {}
    if (dailyKey) localStorage.setItem(dailyKey, '1')
    return { ok: true, queued: true, entry: queued || entry }
  }
}

export async function fetchServerCheckins() {
  try {
    const resp = await fetch(`${API_BASE}/api/checkins`)
    if (!resp.ok) return []
    return await resp.json()
  } catch {
    return []
  }
}

export function getCheckins(studentId?: string) {
  try {
    const key = 'qr-checkins'
    const raw = localStorage.getItem(key)
    const records = raw ? JSON.parse(raw) : []
    if (!Array.isArray(records)) return []
    if (studentId === undefined) return records

    const normalizedStudentId = normalizeStudentId(studentId)
    if (!normalizedStudentId) return []
    return records.filter(record => normalizeStudentId(record?.student?.studentId) === normalizedStudentId)
  } catch {
    return []
  }
}
