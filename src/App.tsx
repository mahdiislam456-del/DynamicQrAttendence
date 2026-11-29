import React, { useState, useEffect, useRef, useCallback } from 'react'
import QRCode from 'qrcode'
import * as XLSX from 'xlsx'
import SRS from './SRS'
import MobileScanner from './MobileScanner'
import { submitCheckin, fetchServerCheckins, fetchRoomLock, updateRoomLock, normalizeStudentId, requestRegistrationOtp, verifyRegistrationOtp, loginTeacher, loginStudent, loginDeptHead, requestAuthorityLoginOtp, verifyAuthorityLoginOtp, loginAuthority, fetchManagedUsers, fetchTeacherStudents, removeManagedUser, fetchDeptHeadPendingRequests, fetchDeptHeadDecisionHistory, approveDeptHeadTeacher, rejectDeptHeadTeacher, type ManagedUser, type RoomLock } from './api'
import CheckinsPage from './CheckinsPage'
import UniversityAssistant from './UniversityAssistant'

interface Attendee {
  id: string
  name: string
  studentId: string
  email: string
  checkInTime: Date
  status: 'present' | 'late'
}

interface Session {
  id: string
  course: string
  title: string
  instructor: string
  room: string
  startTime: Date
  totalEnrolled: number
  department?: string
  joinCode?: string
  section?: 'A' | 'B' | 'C' | 'D'
}

interface EnrollmentRequest {
  id: string
  studentName: string
  studentId: string
  studentDepartment: string
  course: string
  courseTitle: string
  courseDepartment: string
  section: 'A' | 'B' | 'C' | 'D'
  teacher: string
  isCrossDept: boolean
  status: 'pending' | 'approved' | 'rejected'
}

type View = 'dashboard' | 'student' | 'admin' | 'srs' | 'scanner' | 'history' | 'assistant'
type Role = 'teacher' | 'student' | 'authority' | 'deptHead'
type RegisteredAccount = { username: string; password: string; role: Role; displayName: string; email: string; department?: string; batch?: string; designation?: string; isApproved?: boolean; isVerified?: boolean; profile?: StudentProfile }

const DEPARTMENTS = [
  { id: 'CSE', name: 'Department of Computer Science & Engineering' },
  { id: 'SWE', name: 'Department of Software Engineering' },
  { id: 'EEE', name: 'Department of Electrical & Electronic Engineering' },
  { id: 'DS', name: 'Department of Data Science' },
  { id: 'BA', name: 'Department of Business Administration' },
  { id: 'ECO', name: 'Department of Economics' },
  { id: 'ENG', name: 'Department of English' },
  { id: 'JMS', name: 'Department of Journalism & Media Studies' },
  { id: 'LAW', name: 'Department of Law & Justice' },
]

interface StudentProfile {
  username: string
  name: string
  studentId: string
  email: string
  profilePhotoUrl?: string
  enrolledCourses: string[]
  teacherName: string
  teacherDepartment: string
  teacherOfficeHours: string
}

interface StudentProblemRequest {
  id: string
  studentName: string
  studentId: string
  course: string
  teacher: string
  type: string
  date: string
  reason: string
  fileName: string
  status: 'pending' | 'reviewed'
}

const STUDENT_PROFILES: Record<string, StudentProfile> = {
  student: {
    username: 'aisha',
    name: 'Aisha Rahman',
    studentId: '123-456-789',
    email: 'aisha.rahman@metrouni.edu.bd',
    enrolledCourses: ['CS 4821'],
    teacherName: 'Dr. Elena Vasquez',
    teacherDepartment: 'Computer Science',
    teacherOfficeHours: 'Tue & Thu, 14:00-16:00',
  },
}

const COURSE_ATTENDANCE_TOTALS: Record<string, { present: number; late: number; absent: number; total: number }> = {
  'CS 4821': { present: 18, late: 2, absent: 1, total: 21 },
  'MATH 3210': { present: 14, late: 3, absent: 2, total: 19 },
  'PHYS 2110': { present: 11, late: 1, absent: 4, total: 16 },
}

function QRCanvas({ token, size = 220, onReady }: { token: string; size?: number; onReady?: (c: HTMLCanvasElement | null) => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return

    const ctx = canvas.getContext('2d')
    if (ctx) {
      ctx.fillStyle = '#fff'
      ctx.fillRect(0, 0, size, size)
    }

    QRCode.toCanvas(canvas, token, {
      width: size,
      margin: 1,
      color: { dark: '#000000', light: '#FFFFFF' },
    }, (err) => {
      if (err) console.error('QR generation error:', err)
    })

    if (onReady) onReady(canvas)
  }, [token, size, onReady])

  return <canvas ref={canvasRef} width={size} height={size} style={{ imageRendering: 'pixelated' }} />
}

const QR_INTERVAL = 5

const SESSIONS: Session[] = [
  { id: 's1', course: 'CS 4821', title: 'Advanced Algorithms', instructor: 'Dr. Elena Vasquez', room: 'Hall B-204', startTime: new Date(Date.now() - 18 * 60000), totalEnrolled: 52, department: 'CSE', section: 'A', joinCode: 'CSE4821' },
  { id: 's2', course: 'MATH 3210', title: 'Linear Algebra', instructor: 'Prof. James Nakamura', room: 'Hall A-101', startTime: new Date(Date.now() - 45 * 60000), totalEnrolled: 38, department: 'CSE', section: 'B', joinCode: 'MATH3210' },
  { id: 's3', course: 'PHYS 2110', title: 'Quantum Mechanics I', instructor: 'Dr. Amira Osei', room: 'Lab C-003', startTime: new Date(Date.now() - 5 * 60000), totalEnrolled: 24, department: 'EEE', section: 'C', joinCode: 'PHYS2110' },
]

const INITIAL_ATTENDEES: Attendee[] = [
  { id: 'a1', name: 'Alice Thornton', studentId: 'CS2024001', email: 'a.thornton@uni.edu', checkInTime: new Date(Date.now() - 16 * 60000), status: 'present' },
  { id: 'a2', name: 'Marcus Okafor', studentId: 'CS2024002', email: 'm.okafor@uni.edu', checkInTime: new Date(Date.now() - 15 * 60000), status: 'present' },
  { id: 'a3', name: 'Priya Menon', studentId: 'CS2024003', email: 'p.menon@uni.edu', checkInTime: new Date(Date.now() - 14 * 60000), status: 'present' },
  { id: 'a4', name: 'Luca Ferretti', studentId: 'CS2024004', email: 'l.ferretti@uni.edu', checkInTime: new Date(Date.now() - 13 * 60000), status: 'present' },
  { id: 'a5', name: 'Zara Khalid', studentId: 'CS2024005', email: 'z.khalid@uni.edu', checkInTime: new Date(Date.now() - 11 * 60000), status: 'present' },
  { id: 'a6', name: 'Tom Westbrook', studentId: 'CS2024006', email: 't.westbrook@uni.edu', checkInTime: new Date(Date.now() - 9 * 60000), status: 'present' },
  { id: 'a7', name: 'Ingrid Lindqvist', studentId: 'CS2024007', email: 'i.lindqvist@uni.edu', checkInTime: new Date(Date.now() - 7 * 60000), status: 'present' },
  { id: 'a8', name: 'Carlos Reyes', studentId: 'CS2024008', email: 'c.reyes@uni.edu', checkInTime: new Date(Date.now() - 5 * 60000), status: 'late' },
  { id: 'a9', name: 'Nadia Petrova', studentId: 'CS2024009', email: 'n.petrova@uni.edu', checkInTime: new Date(Date.now() - 3 * 60000), status: 'late' },
  { id: 'a10', name: 'Jin-ho Park', studentId: 'CS2024010', email: 'j.park@uni.edu', checkInTime: new Date(Date.now() - 90000), status: 'late' },
]

const SIMULATED_NAMES = [
  ['Fatima Al-Rashid', 'CS2024011'], ['Samuel Obi', 'CS2024012'],
  ['Mei-Ling Wu', 'CS2024013'], ['Arjun Sharma', 'CS2024014'],
  ['Chloe Beaumont', 'CS2024015'], ['Diego Morales', 'CS2024016'],
]

function fmt(d: Date) {
  return d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
}

function fmtShort(d: Date) {
  return d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })
}

function upsertAttendee(attendees: Attendee[], next: Attendee) {
  const normalizedNextId = normalizeStudentId(next.studentId)
  const withoutDuplicate = attendees.filter(student => normalizeStudentId(student.studentId) !== normalizedNextId)
  return [next, ...withoutDuplicate]
}

const QR_TTL_MS = 5000
const LATE_GRACE_MS = 10 * 60 * 1000
const QR_SECRET = 'campus-qr-v1'

function hashTokenPayload(value: string) {
  let hash = 2166136261
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return (hash >>> 0).toString(36).toUpperCase().padStart(8, '0')
}

function generateToken(sessionId: string, rotation: number, teacherName: string, courseCode: string) {
  const slot = Math.floor(Date.now() / QR_TTL_MS)
  const teacherKey = hashTokenPayload(teacherName.trim().toLowerCase())
  const courseKey = hashTokenPayload(courseCode.trim().toUpperCase())
  const payload = `${sessionId}|${teacherKey}|${courseKey}|${rotation}|${slot}|${QR_SECRET}`
  const signature = hashTokenPayload(payload)
  return `QR-${sessionId}-${teacherKey}-${courseKey}-${rotation}-${slot}-${signature}`
}

function generateOfflineToken(sessionId: string, teacherName: string, courseCode: string) {
  const expiresAt = Date.now() + 8000
  const teacherKey = hashTokenPayload(teacherName.trim().toLowerCase())
  const courseKey = hashTokenPayload(courseCode.trim().toUpperCase())
  const payload = `${sessionId}|${teacherKey}|${courseKey}|OFFLINE|${expiresAt}|${QR_SECRET}`
  const signature = hashTokenPayload(payload)
  return `QR-${sessionId}-${teacherKey}-${courseKey}-OFFLINE-${expiresAt}-${signature}`
}

function isTokenValid(token: string, expectedSessionId?: string, now = Date.now()) {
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

  const rotation = Number(rotationStr)
  const slot = Number(slotStr)
  const currentSlot = Math.floor(now / QR_TTL_MS)

  if (!Number.isFinite(rotation) || !Number.isFinite(slot)) return false

  const expectedSignature = hashTokenPayload(`${sessionId}|${teacherKey}|${courseKey}|${rotation}|${slot}|${QR_SECRET}`)
  return signature === expectedSignature && currentSlot === slot
}

let simCounter = 0

const audioState: { ctx: AudioContext | null } = { ctx: null }

function ensureAudioContext() {
  if (typeof window === 'undefined') return null
  const AudioCtor = window.AudioContext || (window as any).webkitAudioContext
  if (!AudioCtor) return null
  if (!audioState.ctx) {
    audioState.ctx = new AudioCtor()
  }
  return audioState.ctx
}

function playTone(kind: 'success' | 'tick' | 'warning' = 'success', enabled = true) {
  if (!enabled) return
  const ctx = ensureAudioContext()
  if (!ctx) return

  const now = ctx.currentTime
  const oscillator = ctx.createOscillator()
  const gainNode = ctx.createGain()
  const startFreq = kind === 'warning' ? 210 : kind === 'tick' ? 880 : 620
  const endFreq = kind === 'warning' ? 160 : kind === 'tick' ? 620 : 920

  oscillator.type = kind === 'warning' ? 'triangle' : 'sine'
  oscillator.frequency.setValueAtTime(startFreq, now)
  oscillator.frequency.exponentialRampToValueAtTime(endFreq, now + (kind === 'warning' ? 0.12 : 0.18))

  gainNode.gain.setValueAtTime(0.0001, now)
  gainNode.gain.exponentialRampToValueAtTime(0.08, now + 0.01)
  gainNode.gain.exponentialRampToValueAtTime(0.0001, now + (kind === 'warning' ? 0.18 : 0.3))

  oscillator.connect(gainNode)
  gainNode.connect(ctx.destination)
  oscillator.start(now)
  oscillator.stop(now + (kind === 'warning' ? 0.2 : 0.32))

  void ctx.resume()
}

function CountdownRing({ seconds, total }: { seconds: number; total: number }) {
  const r = 24
  const circumference = 2 * Math.PI * r
  const offset = circumference * (1 - seconds / total)

  return (
    <svg width="60" height="60" viewBox="0 0 60 60" style={{ transform: 'rotate(-90deg)' }}>
      <circle cx="30" cy="30" r={r} fill="none" stroke="var(--color-border-bright)" strokeWidth="3" />
      <circle
        cx="30"
        cy="30"
        r={r}
        fill="none"
        stroke="var(--color-accent)"
        strokeWidth="3"
        strokeDasharray={circumference}
        strokeDashoffset={offset}
        strokeLinecap="round"
        style={{ transition: 'stroke-dashoffset 0.5s linear' }}
      />
      <text
        x="30"
        y="30"
        textAnchor="middle"
        dominantBaseline="central"
        fill="var(--color-text)"
        style={{ transform: 'rotate(90deg) translate(0, -60px)', fontFamily: 'var(--font-mono)', fontSize: '13px', fontWeight: 500 }}
      >
        {seconds}
      </text>
    </svg>
  )
}

function AttendanceTrendChart({ values }: { values: number[] }) {
  const width = 520
  const height = 170
  const padding = 24
  const maxValue = 100
  const minValue = 0

  const points = values.map((value, index) => {
    const x = padding + (index / (values.length - 1)) * (width - padding * 2)
    const y = height - padding - ((value - minValue) / (maxValue - minValue || 1)) * (height - padding * 2)
    return { x, y }
  })

  const linePath = points.map((point, index) => `${index === 0 ? 'M' : 'L'} ${point.x} ${point.y}`).join(' ')
  const areaPath = `${linePath} L ${points[points.length - 1].x} ${height - padding} L ${points[0].x} ${height - padding} Z`

  return (
    <svg viewBox={`0 0 ${width} ${height}`} style={{ width: '100%', height: 170, display: 'block' }}>
      {[0, 25, 50, 75, 100].map(step => {
        const y = height - padding - (step / 100) * (height - padding * 2)
        return (
          <g key={step}>
            <line x1={padding} x2={width - padding} y1={y} y2={y} stroke="rgba(148,163,184,0.12)" strokeDasharray="4 6" />
            <text x={6} y={y + 4} fill="rgba(186,197,234,0.6)" fontSize="10" fontFamily="var(--font-mono)">{step}%</text>
          </g>
        )
      })}

      <path d={areaPath} fill="url(#attendanceAreaGradient)" opacity={0.8} />
      <path d={linePath} fill="none" stroke="url(#attendanceLineGradient)" strokeWidth="3" strokeLinecap="round" />
      {points.map((point, idx) => (
        <circle key={idx} cx={point.x} cy={point.y} r={4} fill={idx === points.length - 1 ? '#00e87a' : '#8b5cf6'} stroke="#0b1220" strokeWidth="2" />
      ))}
      <defs>
        <linearGradient id="attendanceAreaGradient" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stopColor="rgba(0,232,122,0.35)" />
          <stop offset="100%" stopColor="rgba(139,92,246,0.02)" />
        </linearGradient>
        <linearGradient id="attendanceLineGradient" x1="0" x2="1" y1="0" y2="0">
          <stop offset="0%" stopColor="#8b5cf6" />
          <stop offset="100%" stopColor="#00e87a" />
        </linearGradient>
      </defs>
    </svg>
  )
}

const BLANK_FORM = { course: '', title: '', instructor: '', room: '', totalEnrolled: '', joinCode: '', section: 'A' as 'A' | 'B' | 'C' | 'D' }

function AddSessionModal({ onAdd, onClose }: {
  onAdd: (s: Session) => void
  onClose: () => void
}) {
  const [form, setForm] = useState(BLANK_FORM)
  const [errors, setErrors] = useState<Partial<typeof BLANK_FORM>>({})

  const set = (k: keyof typeof BLANK_FORM) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm(f => ({ ...f, [k]: e.target.value }))

  const validate = () => {
    const e: Partial<typeof BLANK_FORM> = {}
    if (!form.course.trim()) e.course = 'Required'
    if (!form.title.trim()) e.title = 'Required'
    if (!form.instructor.trim()) e.instructor = 'Required'
    if (!form.room.trim()) e.room = 'Required'
    if (!form.joinCode.trim()) e.joinCode = 'Required'
    const n = parseInt(form.totalEnrolled)
    if (!form.totalEnrolled || isNaN(n) || n < 1) e.totalEnrolled = 'Enter a valid number'
    setErrors(e)
    return Object.keys(e).length === 0
  }

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!validate()) return
    onAdd({
      id: `custom-${Date.now()}`,
      course: form.course.trim().toUpperCase(),
      title: form.title.trim(),
      instructor: form.instructor.trim(),
      room: form.room.trim(),
      startTime: new Date(),
      totalEnrolled: parseInt(form.totalEnrolled),
      department: 'CSE',
      joinCode: form.joinCode.trim().toUpperCase(),
      section: form.section,
    })
    onClose()
  }

  const fieldStyle = (err?: string): React.CSSProperties => ({
    width: '100%', padding: '9px 12px', borderRadius: 8, border: 'none', outline: 'none',
    backgroundColor: 'var(--color-bg)', color: 'var(--color-text)',
    fontFamily: 'var(--font-display)', fontSize: 13,
    boxShadow: `0 0 0 1px ${err ? 'rgba(244,63,94,0.6)' : 'var(--color-border-bright)'}`,
    transition: 'box-shadow 0.15s',
  })

  const fields: { key: keyof typeof BLANK_FORM; label: string; placeholder: string; type?: string }[] = [
    { key: 'course', label: 'Course Code', placeholder: 'e.g. CS 4821' },
    { key: 'title', label: 'Session Title', placeholder: 'e.g. Advanced Algorithms' },
    { key: 'instructor', label: 'Instructor Name', placeholder: 'e.g. Dr. Elena Vasquez' },
    { key: 'room', label: 'Room / Location', placeholder: 'e.g. Hall B-204' },
    { key: 'joinCode', label: 'Course Secret Code', placeholder: 'e.g. CSE323-AUTUMN' },
    { key: 'totalEnrolled', label: 'Total Enrolled', placeholder: 'e.g. 45', type: 'number' },
  ]

  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 100, backgroundColor: 'rgba(2,6,23,0.72)', backdropFilter: 'blur(8px)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24 }} onClick={e => { if (e.target === e.currentTarget) onClose() }}>
      <div style={{ background: 'linear-gradient(180deg, rgba(17,24,39,0.98), rgba(9,14,24,0.96))', border: '1px solid var(--color-border)', borderRadius: 18, width: '100%', maxWidth: 440, overflow: 'hidden', boxShadow: '0 30px 80px rgba(2,6,23,0.7)' }}>
        <div style={{ padding: '20px 24px', borderBottom: '1px solid var(--color-border)', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div>
            <div style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--color-accent)', letterSpacing: '0.1em', marginBottom: 4 }}>NEW SESSION</div>
            <div style={{ fontSize: 16, fontWeight: 700, color: 'var(--color-text)' }}>Add Your Session</div>
          </div>
          <button onClick={onClose} style={{ width: 32, height: 32, borderRadius: 8, border: 'none', cursor: 'pointer', backgroundColor: 'var(--color-surface-2)', color: 'var(--color-muted)', fontSize: 16, display: 'grid', placeItems: 'center' }}>✕</button>
        </div>

        <form onSubmit={submit} style={{ padding: '20px 24px', display: 'flex', flexDirection: 'column', gap: 14 }}>
          {fields.map(f => (
            <div key={f.key}>
              <label style={{ display: 'block', fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--color-muted)', letterSpacing: '0.08em', marginBottom: 6 }}>{f.label.toUpperCase()}</label>
              <input
                type={f.type ?? 'text'}
                placeholder={f.placeholder}
                value={form[f.key]}
                onChange={set(f.key)}
                min={f.type === 'number' ? 1 : undefined}
                style={fieldStyle(errors[f.key])}
                onFocus={e => { e.currentTarget.style.boxShadow = '0 0 0 1.5px var(--color-accent)' }}
                onBlur={e => { e.currentTarget.style.boxShadow = `0 0 0 1px ${errors[f.key] ? 'rgba(244,63,94,0.6)' : 'var(--color-border-bright)'}` }}
              />
              {errors[f.key] && <div style={{ fontSize: 11, color: '#f43f5e', marginTop: 4 }}>{errors[f.key]}</div>}
            </div>
          ))}
          <div>
            <label style={{ display: 'block', fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--color-muted)', letterSpacing: '0.08em', marginBottom: 6 }}>SECTION</label>
            <select value={form.section} onChange={event => setForm(current => ({ ...current, section: event.target.value as 'A' | 'B' | 'C' | 'D' }))} style={fieldStyle()}>
              {(['A', 'B', 'C', 'D'] as const).map(section => <option key={section} value={section}>Section {section}</option>)}
            </select>
          </div>

          <div style={{ display: 'flex', gap: 10, marginTop: 4 }}>
            <button type="button" onClick={onClose} style={{ flex: 1, padding: '10px', borderRadius: 8, border: '1px solid var(--color-border)', cursor: 'pointer', backgroundColor: 'rgba(148,163,184,0.04)', color: 'var(--color-subtle)', fontFamily: 'var(--font-display)', fontSize: 13, fontWeight: 600 }}>Cancel</button>
            <button type="submit" style={{ flex: 2, padding: '10px', borderRadius: 8, border: 'none', cursor: 'pointer', background: 'linear-gradient(135deg, var(--color-accent), #7c6af7)', color: '#07130d', fontFamily: 'var(--font-display)', fontSize: 13, fontWeight: 700 }}>Start Session →</button>
          </div>
        </form>
      </div>
    </div>
  )
}

function ProfilePhotoPreview({ photoUrl, name, theme, size }: { photoUrl: string; name: string; theme: 'dark' | 'light'; size: number }) {
  const [isOpen, setIsOpen] = useState(false)
  const photoButtonRef = useRef<HTMLButtonElement>(null)
  const closeButtonRef = useRef<HTMLButtonElement>(null)
  const wasOpen = useRef(false)

  useEffect(() => {
    if (isOpen) closeButtonRef.current?.focus()
    else if (wasOpen.current) photoButtonRef.current?.focus()
    wasOpen.current = isOpen
  }, [isOpen])

  const initials = name.split(/\s+/).map(part => part[0]).slice(0, 2).join('').toUpperCase()

  return <>
    <button ref={photoButtonRef} type="button" disabled={!photoUrl} aria-label={photoUrl ? `View ${name}'s profile photo` : `${name} initials`} title={photoUrl ? 'View profile photo' : undefined} onClick={() => setIsOpen(true)} style={{ width: size, height: size, aspectRatio: '1', flexShrink: 0, overflow: 'hidden', display: 'grid', placeItems: 'center', padding: 0, borderRadius: '50%', border: '2px solid var(--color-accent)', background: theme === 'light' ? '#e8f5ed' : '#172033', color: 'var(--color-accent)', fontSize: Math.round(size * 0.33), fontWeight: 800, cursor: photoUrl ? 'zoom-in' : 'default' }}>
      {photoUrl ? <img src={photoUrl} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : initials}
    </button>
    {photoUrl && isOpen && <div role="dialog" aria-modal="true" aria-label={`${name}'s profile photo`} onClick={event => { if (event.target === event.currentTarget) setIsOpen(false) }} onKeyDown={event => { if (event.key === 'Escape') setIsOpen(false) }} style={{ position: 'fixed', inset: 0, zIndex: 110, display: 'grid', placeItems: 'center', padding: 24, background: 'rgba(2,6,23,0.84)', backdropFilter: 'blur(8px)' }}>
      <div style={{ position: 'relative', display: 'grid', placeItems: 'center', width: 'min(92vw, 900px)', height: 'min(86vh, 900px)' }}>
        <button ref={closeButtonRef} type="button" className="action-button subtle" aria-label="Close photo preview" onClick={() => setIsOpen(false)} style={{ position: 'absolute', top: 0, right: 0, zIndex: 1, background: 'rgba(15,23,42,0.9)', color: '#ffffff' }}>Close</button>
        <img src={photoUrl} alt={`${name} profile photo`} style={{ display: 'block', maxWidth: '100%', maxHeight: '100%', objectFit: 'contain', borderRadius: 8, boxShadow: '0 24px 80px rgba(0,0,0,0.55)' }} />
      </div>
    </div>}
  </>
}

function StudentDashboard({ theme, onOpenScanner, onProfilePhotoChange, profile, sessions, activeSessionIds, enrollmentRequests, onRequestEnrollment, onSubmitProblem, isVerified }: { theme: 'dark' | 'light'; onOpenScanner: () => void; onProfilePhotoChange: (photoUrl: string) => void; profile: StudentProfile; sessions: Session[]; activeSessionIds: string[]; enrollmentRequests: EnrollmentRequest[]; onRequestEnrollment: (secretCode: string) => boolean; onSubmitProblem: (request: Omit<StudentProblemRequest, 'id' | 'status'>) => void; isVerified: boolean }) {
  const liveSessions = sessions.filter(session => activeSessionIds.includes(session.id))
  const studentCourses = liveSessions
    .filter(session => profile.enrolledCourses.includes(session.course))
    .map(session => ({
      course: session.course,
      title: session.title,
      ...(COURSE_ATTENDANCE_TOTALS[session.course] ?? { present: 0, late: 0, absent: 0, total: 0 }),
    }))
  const emptyCourse = { course: '', title: 'No course enrolled yet', present: 0, late: 0, absent: 0, total: 0 }
  const courseData = studentCourses.length ? studentCourses : [emptyCourse]

  const [selectedCourse, setSelectedCourse] = useState(courseData[0].course)
  const [leaveForm, setLeaveForm] = useState({ type: 'Medical', date: '', reason: '', fileName: '' })
  const [submitted, setSubmitted] = useState(false)
  const [enrollmentCode, setEnrollmentCode] = useState('')
  const [courseSearch, setCourseSearch] = useState('')
  const [enrollmentMessage, setEnrollmentMessage] = useState('')
  const videoRef = useRef<HTMLVideoElement>(null)
  const photoInputRef = useRef<HTMLInputElement>(null)
  const [photoError, setPhotoError] = useState('')
  const [isCameraOpen, setIsCameraOpen] = useState(false)
  const [cameraReady, setCameraReady] = useState(false)
  const [cameraError, setCameraError] = useState('')

  const selectedCourseData = courseData.find(c => c.course === selectedCourse) ?? courseData[0]
  const percentage = selectedCourseData.total > 0
    ? Math.round((selectedCourseData.present + selectedCourseData.late * 0.5) / selectedCourseData.total * 100)
    : 0

  const getRiskTone = (value: number) => {
    if (value >= 85) return { label: 'Healthy', color: '#00e87a', bg: 'rgba(0,232,122,0.12)' }
    if (value >= 75) return { label: 'Warning', color: '#fbbf24', bg: 'rgba(251,191,36,0.12)' }
    return { label: 'Exam risk', color: '#f43f5e', bg: 'rgba(244,63,94,0.12)' }
  }

  const risk = getRiskTone(percentage)
  const hasActiveEnrollment = profile.enrolledCourses.length > 0

  const historyByCourse: Record<string, Record<string, 'present' | 'late' | 'absent'>> = {
    'CS 4821': {
      '2026-09-01': 'present', '2026-09-02': 'present', '2026-09-03': 'late', '2026-09-04': 'present', '2026-09-05': 'present',
      '2026-09-08': 'present', '2026-09-09': 'present', '2026-09-10': 'late', '2026-09-11': 'present', '2026-09-12': 'absent',
      '2026-09-15': 'present', '2026-09-16': 'present', '2026-09-17': 'present', '2026-09-18': 'late', '2026-09-19': 'present',
      '2026-09-22': 'present', '2026-09-23': 'present', '2026-09-24': 'late'
    },
    'MATH 3210': {
      '2026-09-01': 'late', '2026-09-03': 'present', '2026-09-05': 'present', '2026-09-08': 'absent', '2026-09-09': 'present',
      '2026-09-10': 'present', '2026-09-12': 'late', '2026-09-15': 'present', '2026-09-16': 'present', '2026-09-17': 'late',
      '2026-09-19': 'present', '2026-09-22': 'absent', '2026-09-23': 'present'
    },
    'PHYS 2110': {
      '2026-09-02': 'present', '2026-09-04': 'late', '2026-09-06': 'present', '2026-09-09': 'absent', '2026-09-11': 'present',
      '2026-09-12': 'present', '2026-09-15': 'late', '2026-09-18': 'present', '2026-09-20': 'absent', '2026-09-22': 'present',
      '2026-09-24': 'present'
    },
  }

  const history = historyByCourse[selectedCourseData.course] ?? {}
  const daysInMonth = Array.from({ length: 30 }, (_, i) => i + 1)
  const monthDays = daysInMonth.map(day => {
    const key = `2026-09-${String(day).padStart(2, '0')}`
    return { day, status: history[key] ?? null }
  })

  const availableCourses = liveSessions.filter(session => !profile.enrolledCourses.includes(session.course))
  const matchingCourses = availableCourses.filter(course => `${course.course} ${course.title} ${course.department || ''} Section ${course.section || 'A'}`.toLowerCase().includes(courseSearch.trim().toLowerCase()))
  const enrolledTeacherCourses = liveSessions.filter(session => profile.enrolledCourses.includes(session.course))

  const submitEnrollment = (event: React.FormEvent) => {
    event.preventDefault()
    if (!enrollmentCode.trim()) return
    const accepted = onRequestEnrollment(enrollmentCode)
    setEnrollmentMessage(accepted ? 'Code accepted for review. Your teacher must approve the request before attendance is enabled.' : 'Invalid secret code or an existing request was found.')
    setEnrollmentCode('')
  }

  const handleProfilePhoto = (file?: File) => {
    if (!file) return
    if (!file.type.startsWith('image/')) {
      setPhotoError('Choose an image file.')
      return
    }
    if (file.size > 2 * 1024 * 1024) {
      setPhotoError('Choose an image smaller than 2 MB.')
      return
    }
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result !== 'string') return
      onProfilePhotoChange(reader.result)
      setPhotoError('')
    }
    reader.onerror = () => setPhotoError('Unable to read this image. Try another file.')
    reader.readAsDataURL(file)
  }

  useEffect(() => {
    if (!isCameraOpen) {
      setCameraReady(false)
      return
    }

    let cancelled = false
    let stream: MediaStream | null = null
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('Camera access is unavailable in this browser. Use Choose from device instead.')
      return () => undefined
    }

    setCameraError('')
    void navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' }, audio: false })
      .then(cameraStream => {
        if (cancelled) {
          cameraStream.getTracks().forEach(track => track.stop())
          return
        }
        stream = cameraStream
        if (videoRef.current) {
          videoRef.current.srcObject = cameraStream
          void videoRef.current.play().catch(() => setCameraError('Unable to start the camera preview.'))
        }
      })
      .catch(() => setCameraError('Allow camera access in your browser settings, then try again.'))

    return () => {
      cancelled = true
      stream?.getTracks().forEach(track => track.stop())
      if (videoRef.current) videoRef.current.srcObject = null
    }
  }, [isCameraOpen])

  const captureProfilePhoto = () => {
    const video = videoRef.current
    if (!video?.videoWidth || !video.videoHeight) return
    const scale = Math.min(1, 960 / Math.max(video.videoWidth, video.videoHeight))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(video.videoWidth * scale)
    canvas.height = Math.round(video.videoHeight * scale)
    const context = canvas.getContext('2d')
    if (!context) {
      setCameraError('Unable to capture the photo. Please try again.')
      return
    }
    context.drawImage(video, 0, 0, canvas.width, canvas.height)
    onProfilePhotoChange(canvas.toDataURL('image/jpeg', 0.82))
    setPhotoError('')
    setIsCameraOpen(false)
  }

  return (
    <div style={{ padding: 24, display: 'grid', gap: 20 }}>
      {isCameraOpen && <div role="dialog" aria-modal="true" aria-labelledby="profile-camera-title" onClick={event => { if (event.target === event.currentTarget) setIsCameraOpen(false) }} onKeyDown={event => { if (event.key === 'Escape') setIsCameraOpen(false) }} style={{ position: 'fixed', inset: 0, zIndex: 100, display: 'grid', placeItems: 'center', padding: 20, background: 'rgba(2,6,23,0.78)', backdropFilter: 'blur(8px)' }}>
        <div style={{ width: 'min(100%, 520px)', padding: 18, borderRadius: 14, border: '1px solid var(--color-border-bright)', background: 'var(--color-surface)', color: 'var(--color-text)', boxShadow: '0 24px 80px rgba(0,0,0,0.45)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginBottom: 12 }}>
            <div>
              <div id="profile-camera-title" style={{ fontSize: 16, fontWeight: 700 }}>Take a profile photo</div>
              <div style={{ marginTop: 3, fontSize: 12, color: 'var(--color-muted)' }}>Center your face in the camera preview.</div>
            </div>
            <button type="button" className="action-button subtle" aria-label="Close camera" onClick={() => setIsCameraOpen(false)}>Close</button>
          </div>
          {cameraError ? (
            <div role="alert" style={{ display: 'grid', placeItems: 'center', minHeight: 180, padding: 18, borderRadius: 10, background: 'var(--color-bg)', color: 'var(--color-amber)', textAlign: 'center', fontSize: 13 }}>{cameraError}</div>
          ) : (
            <video ref={videoRef} autoPlay playsInline muted onLoadedMetadata={() => setCameraReady(true)} style={{ display: 'block', width: '100%', maxHeight: '62vh', aspectRatio: '4 / 3', objectFit: 'cover', borderRadius: 10, background: '#000000' }} />
          )}
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 14 }}>
            {cameraError && <button type="button" className="action-button subtle" onClick={() => { setCameraError(''); setIsCameraOpen(false); window.setTimeout(() => setIsCameraOpen(true), 0) }}>Try again</button>}
            <button type="button" className="action-button primary" onClick={captureProfilePhoto} disabled={!cameraReady} style={{ opacity: cameraReady ? 1 : 0.55, cursor: cameraReady ? 'pointer' : 'not-allowed' }}>Capture photo</button>
          </div>
        </div>
      </div>}
      <div className="glass-panel" style={{
        borderRadius: 24,
        padding: 20,
        background: theme === 'light'
          ? 'linear-gradient(135deg, rgba(34,197,94,0.08), rgba(255,255,255,0.96))'
          : 'linear-gradient(135deg, rgba(0,232,122,0.08), rgba(15,23,42,0.9))',
        borderColor: theme === 'light' ? 'rgba(34,197,94,0.22)' : 'rgba(0,232,122,0.22)',
      }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 18, alignItems: 'center', flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 14, minWidth: 0 }}>
            <ProfilePhotoPreview photoUrl={profile.profilePhotoUrl || ''} name={profile.name} theme={theme} size={72} />
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--color-muted)', letterSpacing: '0.12em' }}>STUDENT PORTAL</div>
              <div style={{ fontSize: 24, fontWeight: 700, letterSpacing: '-0.05em' }}>{profile.name}</div>
              <div style={{ fontSize: 12, color: 'var(--color-muted)', marginTop: 4 }}>{profile.studentId} · {profile.email}</div>
              <div style={{ display: 'flex', gap: 7, flexWrap: 'wrap', marginTop: 9 }}>
                <input ref={photoInputRef} type="file" accept="image/*" aria-label="Choose a profile photo" onChange={event => handleProfilePhoto(event.target.files?.[0])} style={{ display: 'none' }} />
                <button type="button" className="action-button subtle" onClick={() => { setCameraError(''); setIsCameraOpen(true) }} style={{ padding: '6px 9px', fontSize: 11 }}>Take a photo</button>
                <button type="button" className="action-button subtle" onClick={() => photoInputRef.current?.click()} style={{ padding: '6px 9px', fontSize: 11 }}>Choose from device</button>
              </div>
              {photoError && <div role="alert" style={{ marginTop: 6, color: '#f43f5e', fontSize: 11 }}>{photoError}</div>}
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <span className="status-badge active" style={{ background: risk.bg, color: risk.color, borderColor: risk.color }}>Attendance: {risk.label}</span>
            <span className="status-badge" style={{ background: isVerified ? 'rgba(22,163,74,0.12)' : 'rgba(217,119,6,0.12)', color: isVerified ? '#15803d' : '#b45309', borderColor: isVerified ? '#16a34a' : '#d97706' }}>{isVerified ? 'Profile verified' : 'Verification pending'}</span>
            <button type="button" className="action-button primary" onClick={onOpenScanner} disabled={!isVerified || !hasActiveEnrollment} style={{ padding: '8px 12px', borderRadius: 9, opacity: isVerified && hasActiveEnrollment ? 1 : 0.55, cursor: isVerified && hasActiveEnrollment ? 'pointer' : 'not-allowed' }}>
              Scan attendance QR
            </button>
          </div>
        </div>
        {!isVerified && <div style={{ marginTop: 14, padding: '10px 12px', borderRadius: 10, background: 'rgba(217,119,6,0.1)', border: '1px solid rgba(217,119,6,0.25)', color: theme === 'light' ? '#92400e' : '#fcd34d', fontSize: 12 }}>Complete your student registration before attendance is enabled.</div>}
        {isVerified && !hasActiveEnrollment && <div style={{ marginTop: 14, padding: '10px 12px', borderRadius: 10, background: 'rgba(217,119,6,0.1)', border: '1px solid rgba(217,119,6,0.25)', color: theme === 'light' ? '#92400e' : '#fcd34d', fontSize: 12 }}>Course attendance is locked until a teacher approves your enrollment request.</div>}
      </div>

      <div className="glass-panel" style={{ borderRadius: 24, padding: 20, borderColor: theme === 'light' ? 'rgba(91,117,168,0.24)' : 'rgba(148,163,184,0.2)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 16, flexWrap: 'wrap' }}>
          <div>
            <div style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--color-muted)', letterSpacing: '0.12em' }}>TEACHER INFORMATION</div>
            <div style={{ fontSize: 18, fontWeight: 700, marginTop: 4 }}>Course instructor</div>
          </div>
          <span className="status-badge neutral">Read only</span>
        </div>
        {enrolledTeacherCourses.length ? (
          <div style={{ display: 'grid', gap: 10, marginTop: 16 }}>
            {enrolledTeacherCourses.map(course => (
              <div key={course.id} style={{ display: 'grid', gridTemplateColumns: '1fr repeat(3, minmax(0, 1fr))', gap: 12, border: '1px solid var(--color-border)', borderRadius: 12, padding: 12, background: theme === 'light' ? 'rgba(255,255,255,0.74)' : 'rgba(15,23,42,0.62)' }}>
                <div>
                  <div style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--color-accent)', marginBottom: 5 }}>{course.course}</div>
                  <div style={{ fontSize: 13, fontWeight: 700 }}>{course.title}</div>
                </div>
                <div><div style={{ fontSize: 10, color: 'var(--color-muted)', marginBottom: 5 }}>Teacher</div><div style={{ fontSize: 13, fontWeight: 600 }}>{course.instructor}</div></div>
                <div><div style={{ fontSize: 10, color: 'var(--color-muted)', marginBottom: 5 }}>Room</div><div style={{ fontSize: 13, fontWeight: 600 }}>{course.room}</div></div>
                <div><div style={{ fontSize: 10, color: 'var(--color-muted)', marginBottom: 5 }}>Office hours</div><div style={{ fontSize: 13, fontWeight: 600 }}>Contact instructor</div></div>
              </div>
            ))}
          </div>
        ) : (
          <div style={{ marginTop: 16, padding: 12, borderRadius: 12, border: '1px dashed var(--color-border)', color: 'var(--color-muted)', fontSize: 12 }}>Enroll in a course to see its teacher information.</div>
        )}
        <div style={{ marginTop: 12, fontSize: 12, color: 'var(--color-muted)' }}>Teacher controls and attendance records are not available from the student portal.</div>
      </div>

      <div className="glass-panel" style={{ borderRadius: 24, padding: 20 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap' }}>
          <div>
            <div style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--color-muted)', letterSpacing: '0.12em' }}>COURSE ENROLLMENT</div>
            <div style={{ fontSize: 18, fontWeight: 700, marginTop: 4 }}>Join a teacher's course</div>
          </div>
          <span className="status-badge active">{profile.enrolledCourses.length} enrolled</span>
        </div>
        <div style={{ marginTop: 8, fontSize: 12, color: 'var(--color-muted)' }}>{liveSessions.length ? 'Enter the secret code supplied by your teacher. Valid requests remain pending until teacher approval.' : 'No teacher has started a course session yet. Course join codes will appear here when a session is live.'}</div>
        <form onSubmit={submitEnrollment} style={{ display: 'flex', gap: 10, alignItems: 'end', flexWrap: 'wrap', marginTop: 14 }}>
          <label style={{ display: 'grid', gap: 6, flex: '1 1 260px' }}>
            <span style={{ fontSize: 11, color: 'var(--color-muted)' }}>Search live course</span>
            <input value={courseSearch} onChange={event => setCourseSearch(event.target.value)} placeholder="Search by course code or title" style={{ background: 'var(--control-bg)', color: 'var(--control-text)', border: '1px solid var(--color-border)', borderRadius: 10, padding: '10px 12px' }} />
          </label>
          <label style={{ display: 'grid', gap: 6, flex: '1 1 260px' }}>
            <span style={{ fontSize: 11, color: 'var(--color-muted)' }}>Enter Course Secret Code</span>
            <input value={enrollmentCode} onChange={event => setEnrollmentCode(event.target.value.toUpperCase())} placeholder="e.g. CSE4821" style={{ background: 'var(--control-bg)', color: 'var(--control-text)', border: '1px solid var(--color-border)', borderRadius: 10, padding: '10px 12px' }} />
          </label>
          <button type="submit" className="action-button primary" disabled={!enrollmentCode.trim() || !liveSessions.length} style={{ padding: '10px 14px', borderRadius: 10 }}>Request enrollment</button>
        </form>
        {courseSearch.trim() && <div style={{ display: 'grid', gap: 8, marginTop: 12 }}>
          {matchingCourses.length ? matchingCourses.map(course => <button key={course.id} type="button" onClick={() => { setCourseSearch(''); setEnrollmentCode(''); setEnrollmentMessage(`${course.course} · Section ${course.section || 'A'} selected. Enter the secret code provided by your teacher.`) }} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, textAlign: 'left', padding: '9px 11px', borderRadius: 10, border: '1px solid var(--color-border)', background: 'var(--control-bg)', color: 'var(--control-text)', cursor: 'pointer' }}><span><strong>{course.course} · Section {course.section || 'A'}</strong> · {course.title}<small style={{ display: 'block', color: 'var(--color-muted)', marginTop: 3 }}>{course.department || 'Department not specified'} · {course.instructor}</small></span><span style={{ color: 'var(--color-accent)', fontSize: 11 }}>Select course</span></button>) : <div style={{ fontSize: 12, color: 'var(--color-muted)' }}>No matching live course found.</div>}
        </div>}
        {enrollmentMessage && <div style={{ marginTop: 10, fontSize: 12, color: 'var(--color-accent)' }}>{enrollmentMessage}</div>}
        {enrollmentRequests.length > 0 && <div style={{ display: 'grid', gap: 8, marginTop: 14 }}>{enrollmentRequests.map(request => <div key={request.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '9px 11px', borderRadius: 10, border: '1px solid var(--color-border)' }}><span>{request.course} · {request.courseTitle}</span><strong style={{ color: request.status === 'approved' ? '#16a34a' : request.status === 'rejected' ? '#dc2626' : '#d97706' }}>{request.status === 'pending' ? 'Pending Teacher Approval' : request.status.toUpperCase()}</strong></div>)}</div>}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 420px), 1fr))', gap: 20 }}>
        <div className="glass-panel" style={{ borderRadius: 24, padding: 20 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
            <div>
              <div style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--color-muted)', letterSpacing: '0.12em' }}>COURSE STATUS</div>
              <div style={{ fontSize: 18, fontWeight: 700 }}>Current attendance</div>
            </div>
            <span style={{ fontSize: 12, fontFamily: 'var(--font-mono)', color: 'var(--color-accent)' }}>{percentage}%</span>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {studentCourses.length ? studentCourses.map(course => {
              const coursePct = Math.round((course.present + course.late * 0.5) / course.total * 100)
              const courseTone = getRiskTone(coursePct)
              return (
                <button key={course.course} onClick={() => setSelectedCourse(course.course)} style={{ textAlign: 'left', width: '100%', border: selectedCourse === course.course ? '1px solid var(--color-accent)' : '1px solid var(--color-border)', borderRadius: 14, background: theme === 'light' ? 'rgba(255,255,255,0.9)' : 'rgba(15, 23, 42, 0.75)', padding: 14, cursor: 'pointer' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                    <div>
                      <div style={{ fontSize: 11, fontFamily: 'var(--font-mono)', color: 'var(--color-muted)' }}>{course.course}</div>
                      <div style={{ fontSize: 13, fontWeight: 600 }}>{course.title}</div>
                    </div>
                    <span style={{ fontSize: 11, fontFamily: 'var(--font-mono)', color: courseTone.color }}>{coursePct}%</span>
                  </div>
                  <div style={{ height: 9, borderRadius: 999, background: 'rgba(148,163,184,0.12)', overflow: 'hidden' }}>
                    <div style={{ width: `${coursePct}%`, height: '100%', background: `linear-gradient(90deg, ${courseTone.color}, ${courseTone.color === '#00e87a' ? '#8b5cf6' : '#fbbf24'})`, borderRadius: 999 }} />
                  </div>
                </button>
              )
            }) : (
              <div style={{ padding: 14, borderRadius: 12, border: '1px dashed var(--color-border)', color: 'var(--color-muted)', fontSize: 12 }}>
                No course enrolled yet. Use the Course Enrollment form below to join a teacher's course.
              </div>
            )}
          </div>
        </div>

        <div className="glass-panel" style={{ borderRadius: 24, padding: 20 }}>
          <div style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--color-muted)', letterSpacing: '0.12em', marginBottom: 12 }}>ATTENDANCE HEALTH</div>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
            <div style={{ fontSize: 30, fontWeight: 700, letterSpacing: '-0.06em' }}>{percentage}%</div>
            <div style={{ padding: '7px 10px', borderRadius: 999, border: `1px solid ${risk.color}`, background: risk.bg, color: risk.color, fontSize: 11, fontWeight: 700 }}>{risk.label}</div>
          </div>
          <div style={{ height: 12, borderRadius: 999, background: 'rgba(148,163,184,0.12)', overflow: 'hidden', marginBottom: 12 }}>
            <div style={{ width: `${percentage}%`, height: '100%', background: `linear-gradient(90deg, ${risk.color}, #8b5cf6)`, borderRadius: 999 }} />
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 10 }}>
            <div style={{ padding: 12, borderRadius: 12, background: 'rgba(0,232,122,0.08)', border: '1px solid rgba(0,232,122,0.2)' }}>
              <div style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--color-muted)' }}>Present</div>
              <div style={{ fontSize: 18, fontWeight: 700 }}>{selectedCourseData.present}</div>
            </div>
            <div style={{ padding: 12, borderRadius: 12, background: 'rgba(251,191,36,0.08)', border: '1px solid rgba(251,191,36,0.2)' }}>
              <div style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--color-muted)' }}>Late</div>
              <div style={{ fontSize: 18, fontWeight: 700 }}>{selectedCourseData.late}</div>
            </div>
            <div style={{ padding: 12, borderRadius: 12, background: 'rgba(244,63,94,0.08)', border: '1px solid rgba(244,63,94,0.2)' }}>
              <div style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--color-muted)' }}>Absent</div>
              <div style={{ fontSize: 18, fontWeight: 700 }}>{selectedCourseData.absent}</div>
            </div>
          </div>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 360px), 1fr))', gap: 20 }}>
        <div className="glass-panel" style={{ borderRadius: 24, padding: 20 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
            <div>
              <div style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--color-muted)', letterSpacing: '0.12em' }}>REQUEST</div>
              <div style={{ fontSize: 18, fontWeight: 700 }}>Leave / absence request</div>
            </div>
            <span className="status-badge neutral">Teacher review</span>
          </div>

          <form onSubmit={e => {
            e.preventDefault()
            if (!selectedCourseData.course || !leaveForm.reason.trim()) return
            const selectedSession = sessions.find(session => session.course === selectedCourseData.course)
            onSubmitProblem({
              studentName: profile.name,
              studentId: profile.studentId,
              course: selectedCourseData.course,
              teacher: selectedSession?.instructor ?? profile.teacherName,
              type: leaveForm.type,
              date: leaveForm.date,
              reason: leaveForm.reason.trim(),
              fileName: leaveForm.fileName,
            })
            setSubmitted(true)
          }} style={{ display: 'grid', gap: 12 }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 12 }}>
              <label style={{ display: 'grid', gap: 6 }}>
                <span style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--color-muted)' }}>TYPE</span>
                <select value={leaveForm.type} onChange={e => setLeaveForm({ ...leaveForm, type: e.target.value })} style={{ background: 'rgba(148,163,184,0.04)', border: '1px solid var(--color-border)', color: 'var(--color-text)', borderRadius: 10, padding: '10px 12px', fontSize: 13 }}>
                  <option>Medical</option>
                  <option>Official</option>
                  <option>Family emergency</option>
                  <option>Other</option>
                </select>
              </label>

              <label style={{ display: 'grid', gap: 6 }}>
                <span style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--color-muted)' }}>DATE</span>
                <input type="date" value={leaveForm.date} onChange={e => setLeaveForm({ ...leaveForm, date: e.target.value })} style={{ background: 'rgba(148,163,184,0.04)', border: '1px solid var(--color-border)', color: 'var(--color-text)', borderRadius: 10, padding: '10px 12px', fontSize: 13 }} />
              </label>
            </div>

            <label style={{ display: 'grid', gap: 6 }}>
              <span style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--color-muted)' }}>REASON</span>
              <textarea value={leaveForm.reason} onChange={e => setLeaveForm({ ...leaveForm, reason: e.target.value })} rows={4} placeholder="Explain the reason and class affected..." style={{ resize: 'vertical', background: 'rgba(148,163,184,0.04)', border: '1px solid var(--color-border)', color: 'var(--color-text)', borderRadius: 10, padding: '10px 12px', fontSize: 13 }} />
            </label>

            <label style={{ display: 'grid', gap: 6 }}>
              <span style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--color-muted)' }}>ATTACHMENT</span>
              <input type="file" onChange={e => setLeaveForm({ ...leaveForm, fileName: e.target.files?.[0]?.name ?? '' })} style={{ background: 'rgba(148,163,184,0.04)', border: '1px solid var(--color-border)', color: 'var(--color-text)', borderRadius: 10, padding: '10px 12px', fontSize: 13 }} />
              {leaveForm.fileName && <span style={{ fontSize: 11, color: 'var(--color-accent)' }}>{leaveForm.fileName}</span>}
            </label>

            <button type="submit" className="action-button primary" style={{ width: '100%', justifyContent: 'center' }}>Submit request</button>
            {submitted && <div style={{ fontSize: 12, color: 'var(--color-accent)' }}>Request submitted for review.</div>}
          </form>
        </div>

        <div className="glass-panel" style={{ borderRadius: 24, padding: 20 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
            <div>
              <div style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--color-muted)', letterSpacing: '0.12em' }}>CALENDAR</div>
              <div style={{ fontSize: 18, fontWeight: 700 }}>{selectedCourseData.course} attendance history</div>
            </div>
            <span className="status-badge neutral">Sep 2026</span>
          </div>

          <div aria-label="Attendance status legend" style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginBottom: 10, fontSize: 10, color: 'var(--color-muted)' }}>
            <span><strong style={{ color: 'var(--color-accent)' }}>P</strong> Present</span>
            <span><strong style={{ color: 'var(--color-amber)' }}>L</strong> Late</span>
            <span><strong style={{ color: 'var(--color-red)' }}>A</strong> Absent</span>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: 6 }}>
            {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(day => (
              <div key={day} style={{ textAlign: 'center', fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--color-muted)' }}>{day}</div>
            ))}

            {monthDays.map(item => {
              const isLateOrAbsent = item.status === 'late' || item.status === 'absent'
              const isPresent = item.status === 'present'

              const tone = isPresent
                ? theme === 'light'
                  ? 'rgba(0,232,122,0.12)'
                  : 'rgba(0,232,122,0.14)'
                : isLateOrAbsent
                  ? theme === 'light'
                    ? '#ffffff'
                    : 'rgba(15,23,42,0.94)'
                  : 'rgba(148,163,184,0.04)'

              const border = isPresent
                ? 'rgba(0,232,122,0.3)'
                : isLateOrAbsent
                  ? theme === 'light'
                    ? 'rgba(15,23,42,0.12)'
                    : 'rgba(255,255,255,0.12)'
                  : 'rgba(148,163,184,0.12)'

              const text = isPresent
                ? theme === 'light'
                  ? '#0f172a'
                  : '#00e87a'
                : isLateOrAbsent
                  ? theme === 'light'
                    ? '#111827'
                    : '#ffffff'
                  : 'var(--color-muted)'

              const statusMarker = item.status === 'present' ? 'P' : item.status === 'late' ? 'L' : item.status === 'absent' ? 'A' : '—'

              return (
                <div key={item.day} title={`${item.day}: ${item.status || 'No record'}`} aria-label={`${item.day}: ${item.status || 'No attendance record'}`} style={{ minWidth: 0, minHeight: 40, aspectRatio: '1 / 1', padding: '5px 4px', overflow: 'hidden', borderRadius: 8, background: tone, border: `1px solid ${border}`, display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
                  <div style={{ fontSize: 11, lineHeight: 1, color: 'var(--color-text)' }}>{item.day}</div>
                  <div aria-hidden="true" style={{ fontSize: 10, lineHeight: 1, fontWeight: 700, fontFamily: 'var(--font-mono)', color: text, textAlign: 'center' }}>{statusMarker}</div>
                </div>
              )
            })}
          </div>
        </div>
      </div>
    </div>
  )
}

function Dashboard({ toggles, onToggle, theme, emitToast, soundEnabled, sessions, onSessionsChange, enrolledStudents, instructorName, canApproveCourseRequests = false, problemRequests, enrollmentRequests, onReviewEnrollment, onRemoveEnrolledStudent, onSessionStateChange }: { toggles?: Record<string, boolean>; onToggle?: (key: string) => void; theme?: 'dark' | 'light'; emitToast?: (message: string, tone?: 'success' | 'warning' | 'tick') => void; soundEnabled: boolean; sessions: Session[]; onSessionsChange: React.Dispatch<React.SetStateAction<Session[]>>; enrolledStudents: StudentProfile[]; instructorName?: string; canApproveCourseRequests?: boolean; problemRequests: StudentProblemRequest[]; enrollmentRequests: EnrollmentRequest[]; onReviewEnrollment: (id: string, status: 'approved' | 'rejected') => void; onRemoveEnrolledStudent: (studentId: string, course: string) => void; onSessionStateChange?: (sessionId: string, active: boolean) => void }) {
  const visibleSessions = instructorName ? sessions.filter(item => item.instructor === instructorName) : sessions
  const visibleProblemRequests = problemRequests.filter(request => !instructorName || request.teacher === instructorName)
  const visibleEnrollmentRequests = canApproveCourseRequests
    ? enrollmentRequests.filter(request => (!instructorName || request.teacher === instructorName) && request.status === 'pending')
    : []
  const emptyTeacherSession: Session = { id: 'no-session', course: '', title: 'No sessions assigned', instructor: instructorName || 'No instructor', room: '—', startTime: new Date(), totalEnrolled: 0 }
  const initialSession = visibleSessions[0] || emptyTeacherSession
  const [activeSessionId, setActiveSessionId] = useState(initialSession.id)
  const [isActive, setIsActive] = useState(visibleSessions.length > 0)
  const [isCourseFinished, setIsCourseFinished] = useState(false)
  const [showAttendanceSheet, setShowAttendanceSheet] = useState(false)
  const [showEnrolledSheet, setShowEnrolledSheet] = useState(false)
  const [countdown, setCountdown] = useState(QR_INTERVAL)
  const [rotation, setRotation] = useState(0)
  const [token, setToken] = useState(() => generateToken(initialSession.id, 0, initialSession.instructor, initialSession.course))
  const [offlineMode, setOfflineMode] = useState(false)
  const [offlineToken, setOfflineToken] = useState(() => generateOfflineToken(initialSession.id, initialSession.instructor, initialSession.course))
  const [qrCanvas, setQrCanvas] = useState<HTMLCanvasElement | null>(null)
  const [attendees, setAttendees] = useState<Attendee[]>(INITIAL_ATTENDEES)
  const [now, setNow] = useState(new Date())
  const [tab, setTab] = useState<'roster' | 'analytics'>('roster')
  const [simIdx, setSimIdx] = useState(0)
  const [justAdded, setJustAdded] = useState<string | null>(null)
  const [showAddModal, setShowAddModal] = useState(false)
  const [statusFilter, setStatusFilter] = useState<'all' | 'present' | 'late'>('all')
  const [searchQuery, setSearchQuery] = useState('')
  const [manualStudentId, setManualStudentId] = useState('CS2024001')
  const [manualStatus, setManualStatus] = useState<'present' | 'late'>('late')
  const [manualReason, setManualReason] = useState('Phone/camera issue')
  const [scanToast, setScanToast] = useState<string | null>(null)
  const [roomLock, setRoomLock] = useState<RoomLock | null>(null)
  const [isEditingRoom, setIsEditingRoom] = useState(false)
  const [roomDraft, setRoomDraft] = useState('')

  const session = visibleSessions.find(s => s.id === activeSessionId) ?? visibleSessions[0] ?? emptyTeacherSession
  const teacherIdentity = instructorName || session.instructor
  const ownsRoomLock = roomLock?.sessionId === session.id && roomLock.teacher === teacherIdentity

  useEffect(() => {
    setRoomDraft(session.room)
    setIsEditingRoom(false)
  }, [session.id, session.room])

  useEffect(() => {
    let cancelled = false
    const refreshRoomLock = async () => {
      try {
        const nextLock = await fetchRoomLock(session.room)
        if (!cancelled) setRoomLock(nextLock)
      } catch {
        if (!cancelled) setRoomLock(null)
      }
    }
    setRoomLock(null)
    void refreshRoomLock()
    const interval = window.setInterval(() => void refreshRoomLock(), 5000)
    return () => {
      cancelled = true
      window.clearInterval(interval)
    }
  }, [session.room])

  useEffect(() => {
    if (session.id !== 'no-session') onSessionStateChange?.(session.id, isActive && !isCourseFinished)
  }, [isActive, isCourseFinished, onSessionStateChange, session.id])

  useEffect(() => {
    const onCheckedIn = (e: Event) => {
      const detail = (e as CustomEvent).detail as { token: string; time: number; student?: { name?: string; studentId?: string; email?: string } }
      if (!detail) return
      const parts = detail.token.split('-')
      const sid = parts.length >= 7 ? parts.slice(1, -5).join('-') : parts[1] ?? activeSessionId
      if (sid !== activeSessionId) return

      const newAttendee: Attendee = {
        id: `scan-${detail.time}`,
        name: detail.student?.name || 'Registered student',
        studentId: detail.student?.studentId || detail.token,
        email: detail.student?.email || '',
        checkInTime: new Date(detail.time),
        status: detail.time > session.startTime.getTime() + LATE_GRACE_MS ? 'late' : 'present',
      }

      setAttendees(prev => upsertAttendee(prev, newAttendee))
      setJustAdded(newAttendee.id)
      playTone('success', soundEnabled)
      setTimeout(() => setJustAdded(null), 2000)
    }

    window.addEventListener('qr:checked-in', onCheckedIn as EventListener)
    return () => window.removeEventListener('qr:checked-in', onCheckedIn as EventListener)
  }, [activeSessionId, session.startTime, soundEnabled])

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000)
    return () => clearInterval(id)
  }, [])

  useEffect(() => {
    if (!isActive) return
    const id = setInterval(() => {
      setCountdown(c => {
        if (c <= 1) {
          if (offlineMode) {
            setOfflineToken(generateOfflineToken(activeSessionId, session.instructor, session.course))
            return QR_INTERVAL
          }
          setRotation(r => {
            const next = r + 1
            setToken(generateToken(activeSessionId, next, session.instructor, session.course))
            playTone('tick', soundEnabled)
            return next
          })
          return QR_INTERVAL
        }
        return c - 1
      })
    }, 1000)
    return () => clearInterval(id)
  }, [isActive, offlineMode, activeSessionId, session.course, session.instructor, soundEnabled])

  useEffect(() => {
    if (!isActive) return
    const id = setInterval(() => {
      setSimIdx(i => {
        if (i >= SIMULATED_NAMES.length) return i
        const [name, studentId] = SIMULATED_NAMES[i]
        const newAttendee: Attendee = {
          id: `sim-${++simCounter}`,
          name,
          studentId,
          email: `${name.split(' ')[0].toLowerCase()}@uni.edu`,
          checkInTime: new Date(),
          status: 'present',
        }

        setAttendees(prev => upsertAttendee(prev, newAttendee))
        setJustAdded(newAttendee.id)
        playTone('success', soundEnabled)
        setTimeout(() => setJustAdded(null), 2000)
        return i + 1
      })
    }, 12000)
    return () => clearInterval(id)
  }, [isActive, soundEnabled])

  const handleSessionChange = useCallback((id: string) => {
    setActiveSessionId(id)
    setCountdown(QR_INTERVAL)
    setRotation(0)
    const nextSession = visibleSessions.find(item => item.id === id)
    setToken(generateToken(id, 0, nextSession?.instructor ?? 'Unknown Instructor', nextSession?.course ?? id))
    setOfflineToken(generateOfflineToken(id, nextSession?.instructor ?? 'Unknown Instructor', nextSession?.course ?? id))
    setAttendees(INITIAL_ATTENDEES)
    setSimIdx(0)
    setIsCourseFinished(false)
    setOfflineMode(false)
  }, [visibleSessions])

  const handleAddSession = useCallback((s: Session) => {
    const teacherSession = instructorName ? { ...s, instructor: instructorName } : s
    onSessionsChange(prev => [...prev, teacherSession])
    handleSessionChange(teacherSession.id)
    setIsActive(true)
  }, [handleSessionChange, instructorName, onSessionsChange])

  const present = attendees.filter(a => a.status === 'present').length
  const late = attendees.filter(a => a.status === 'late').length
  const total = attendees.length
  const enrollmentLimit = Math.max(1, session.totalEnrolled)
  const absent = Math.max(0, session.totalEnrolled - total)
  const attendancePct = Math.round((total / enrollmentLimit) * 100)
  const courseDays = COURSE_ATTENDANCE_TOTALS[session.course]?.total ?? session.totalEnrolled
  const finishedRoster = Array.from(new Map([
    ...enrolledStudents
      .filter(profile => profile.enrolledCourses.includes(session.course))
      .map(profile => [profile.studentId, { name: profile.name, studentId: profile.studentId, email: profile.email }] as const),
    ...attendees.map(student => [student.studentId, { name: student.name, studentId: student.studentId, email: student.email }] as const),
  ]).values())
  const finishedTotals = finishedRoster.map((student, index) => {
    const linkedProfile = enrolledStudents.find(profile => profile.studentId === student.studentId && profile.enrolledCourses.includes(session.course))
    const recorded = COURSE_ATTENDANCE_TOTALS[session.course]
    const totalPresent = linkedProfile && recorded ? recorded.present : Math.max(1, courseDays - 4 - (index % 4))
    const totalLate = linkedProfile && recorded ? recorded.late : 1 + (index % 3)
    return {
      student,
      present: totalPresent,
      late: totalLate,
      absent: Math.max(0, courseDays - totalPresent - totalLate),
      total: courseDays,
      isEnrolled: Boolean(linkedProfile),
    }
  })
  const enrolledCount = enrolledStudents.filter(profile => profile.enrolledCourses.includes(session.course)).length
  const trendSeries = [42, 48, 53, 56, 61, 69, 77, Math.max(40, attendancePct)]
  const avgCheckinMinutes = total ? Math.round(attendees.reduce((sum, a) => sum + (Date.now() - a.checkInTime.getTime()) / 60000, 0) / total) : 0
  const liveVelocity = Math.max(1, Math.round((present / Math.max(1, session.totalEnrolled)) * 100))
  const systemHealth = Math.min(99, Math.max(80, attendancePct + 12))
  const onTimeRate = Math.min(100, Math.max(0, Math.round((present / Math.max(1, total)) * 100)))
  const riskIndex = Math.max(8, Math.min(95, 100 - attendancePct + late * 4))
  const smartSummary = [
    { label: 'Avg. response', value: `${Math.max(1, avgCheckinMinutes)}m`, tone: 'var(--color-accent)' },
    { label: 'Scan integrity', value: `${Math.min(100, attendancePct + 10)}%`, tone: 'var(--color-purple)' },
    { label: 'Queue load', value: `${Math.max(1, late + absent)}`, tone: 'var(--color-amber)' },
  ]
  const capabilityChips = ['Auto-rotate QR', 'Live sync', 'Alerts enabled', 'Role-based access']
  const opsCards = [
    { label: 'System health', value: `${Math.round(systemHealth)}%`, detail: 'check-in sync stable', tone: 'var(--color-accent)' },
    { label: 'Auto-verification', value: '2.4s', detail: 'token validation', tone: 'var(--color-purple)' },
    { label: 'Alert level', value: absent > 5 ? 'Watch' : 'Low', detail: absent > 5 ? 'more students pending' : 'all systems clear', tone: absent > 5 ? 'var(--color-amber)' : 'var(--color-accent)' },
  ]
  const watchList = attendees.slice(0, 4).map((student, index) => ({
    ...student,
    risk: index === 0 ? 'High' : index === 1 ? 'Medium' : 'Low',
    delay: Math.max(2, Math.round((Date.now() - student.checkInTime.getTime()) / 60000)),
  }))
  const filteredAttendees = attendees.filter(a => {
    const matchesStatus = statusFilter === 'all' || a.status === statusFilter
    const query = searchQuery.trim().toLowerCase()
    const matchesSearch = !query || [a.name, a.studentId, a.email].some(value => value.toLowerCase().includes(query))
    return matchesStatus && matchesSearch
  })
  const displayedToken = offlineMode ? offlineToken : token

  const handleManualOverride = useCallback(() => {
    const normalizedStudentId = normalizeStudentId(manualStudentId)
    const target = attendees.find(student => normalizeStudentId(student.studentId) === normalizedStudentId)
    const fallbackName = target?.name ?? 'Manual Student'
    const fallbackEmail = target?.email ?? `${normalizedStudentId.toLowerCase()}@uni.edu`
    const completed: Attendee = {
      id: `manual-${Date.now()}`,
      name: fallbackName,
      studentId: normalizedStudentId,
      email: fallbackEmail,
      checkInTime: new Date(),
      status: manualStatus,
    }

    setAttendees(prev => upsertAttendee(prev, completed))
    setJustAdded(completed.id)
    setTimeout(() => setJustAdded(null), 1600)
    emitToast?.(`${fallbackName} marked ${manualStatus}`, manualStatus === 'late' ? 'warning' : 'success')
  }, [attendees, emitToast, manualStatus, manualStudentId])

  const toggleRoomLock = useCallback(async () => {
    const payload = {
      room: session.room,
      sessionId: session.id,
      course: session.course,
      title: session.title,
      teacher: teacherIdentity,
      locked: !ownsRoomLock,
    }
    try {
      const nextLock = await updateRoomLock(payload)
      setRoomLock(nextLock)
      emitToast?.(ownsRoomLock ? 'Room released for the next class' : `${session.room} reserved for ${session.course}`, ownsRoomLock ? 'success' : 'warning')
    } catch (error) {
      const currentLock = await fetchRoomLock(session.room).catch(() => null)
      setRoomLock(currentLock)
      emitToast?.(error instanceof Error ? error.message : 'Unable to update room reservation', 'warning')
    }
  }, [emitToast, ownsRoomLock, session.course, session.id, session.room, session.title, teacherIdentity])

  const handleSaveRoom = useCallback(async () => {
    const nextRoom = roomDraft.trim()
    if (!nextRoom) {
      emitToast?.('Enter a room before saving', 'warning')
      return
    }
    if (nextRoom === session.room) {
      setIsEditingRoom(false)
      return
    }
    if (ownsRoomLock && roomLock) {
      try {
        await updateRoomLock({ ...roomLock, locked: false })
        setRoomLock(null)
      } catch (error) {
        emitToast?.(error instanceof Error ? error.message : 'Unable to release the current room', 'warning')
        return
      }
    }
    onSessionsChange(previous => previous.map(item => item.id === session.id ? { ...item, room: nextRoom } : item))
    setRoomDraft(nextRoom)
    setIsEditingRoom(false)
    emitToast?.(ownsRoomLock ? 'Room updated and previous reservation released' : 'Session room updated', 'success')
  }, [emitToast, onSessionsChange, ownsRoomLock, roomDraft, roomLock, session.id, session.room])

  const handleExportReport = useCallback((format: 'csv' | 'xlsx' | 'pdf') => {
    const exportRows = finishedTotals.map(({ student, present: totalPresent, late: totalLate, absent: totalAbsent, total: totalDays }) => {
      const attendancePercentage = totalDays > 0 ? Math.round(((totalPresent + totalLate * 0.5) / totalDays) * 100) : 0
      return [student.name, student.studentId, student.email, totalPresent, totalLate, totalAbsent, totalDays, `${attendancePercentage}%`]
    })
    const rows = [
      ['Name', 'Student ID', 'Email', 'Present Days', 'Late Days', 'Absent Days', 'Total Class Days', 'Attendance'],
      ...exportRows,
    ]

    if (format === 'pdf') {
      const content = `
        <html><head><title>Attendance Report</title><style>body{font-family:Arial,sans-serif;padding:24px}table{border-collapse:collapse;width:100%}th,td{border:1px solid #d1d5db;padding:8px;text-align:left;font-size:12px}h2{margin-bottom:16px}</style></head>
        <body>
          <h2>${session.title} Attendance Report</h2>
          <table>
            <thead><tr>${['Name', 'Student ID', 'Email', 'Present Days', 'Late Days', 'Absent Days', 'Total Class Days', 'Attendance'].map(cell => `<th>${cell}</th>`).join('')}</tr></thead>
            <tbody>${exportRows.map(row => `<tr>${row.map(cell => `<td>${cell}</td>`).join('')}</tr>`).join('')}</tbody>
          </table>
        </body></html>
      `
      const printWindow = window.open('', '_blank')
      if (!printWindow) return
      printWindow.document.write(content)
      printWindow.document.close()
      printWindow.focus()
      printWindow.print()
      emitToast?.('PDF print dialog opened')
      return
    }

    const worksheet = XLSX.utils.aoa_to_sheet(rows)
    const workbook = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Attendance')
    XLSX.writeFile(workbook, `attendance-report.${format}`, { bookType: format })
    emitToast?.(format === 'xlsx' ? 'Excel export downloaded' : 'CSV exported')
  }, [emitToast, finishedTotals, session.title])

  const handleQuickAction = useCallback(async (action: string) => {
    if (action === 'Sync roster') {
      const checkins = await fetchServerCheckins()
      const currentSessionCheckins = checkins.filter((checkin: any) => {
        if (typeof checkin?.token !== 'string') return false
        const tokenParts = checkin.token.split('-')
        return tokenParts.length >= 7 && tokenParts.slice(1, -5).join('-') === session.id
      })
      currentSessionCheckins.forEach((checkin: any) => {
        window.dispatchEvent(new CustomEvent('qr:checked-in', { detail: checkin }))
      })
      emitToast?.(currentSessionCheckins.length ? `Roster synced: ${currentSessionCheckins.length} check-ins` : 'No saved check-ins for this class', currentSessionCheckins.length ? 'tick' : 'warning')
      return
    }

    if (action === 'Send reminder') {
      const message = `Attendance reminder: ${session.course} is in progress in ${session.room}. Please scan the class QR code to check in.`
      try {
        if (navigator.share) {
          await navigator.share({ title: `${session.course} attendance reminder`, text: message })
          emitToast?.('Attendance reminder shared')
        } else if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(message)
          emitToast?.('Attendance reminder copied to clipboard')
        } else {
          window.prompt('Copy this class reminder', message)
          emitToast?.('Attendance reminder ready to copy')
        }
      } catch (error) {
        if (!(error instanceof DOMException && error.name === 'AbortError')) {
          emitToast?.('Unable to share attendance reminder', 'warning')
        }
      }
      return
    }

    if (action === 'Lock room') {
      await toggleRoomLock()
      return
    }

    if (action === 'Export summary') handleExportReport('csv')
  }, [emitToast, handleExportReport, session.course, session.id, session.room, toggleRoomLock])

  useEffect(() => {
    if (!isCourseFinished || !ownsRoomLock || !roomLock) return
    void updateRoomLock({ ...roomLock, locked: false })
      .then(setRoomLock)
      .catch(() => emitToast?.('Class finished, but the room reservation could not be released', 'warning'))
  }, [emitToast, isCourseFinished, ownsRoomLock, roomLock])

  const enrolledStudentsForSession = enrolledStudents.filter(profile => profile.enrolledCourses.includes(session.course))
  const handleExportEnrolledStudents = useCallback((format: 'csv' | 'xlsx' | 'pdf') => {
    const rows = [
      ['Student Name', 'Student ID', 'Email', 'Department', 'Section', 'Enrollment Status'],
      ...enrolledStudentsForSession.map(student => {
        const request = enrollmentRequests.find(item => item.studentId === student.studentId && item.course === session.course && item.status === 'approved')
        return [student.name, student.studentId, student.email, student.teacherDepartment || 'CSE', request?.section || session.section || 'A', 'ACTIVE']
      }),
    ]
    const filename = `${session.course || 'student'}-sheet`
    if (format === 'pdf') {
      const escapeHtml = (value: unknown) => String(value).replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character] || character)
      const printWindow = window.open('', '_blank')
      if (!printWindow) return
      const tableRows = rows.slice(1).map(row => `<tr>${row.map(cell => `<td>${escapeHtml(cell)}</td>`).join('')}</tr>`).join('')
      printWindow.document.write(`<html><head><title>${escapeHtml(session.course)} Student Sheet</title><style>body{font-family:Arial,sans-serif;padding:24px}table{border-collapse:collapse;width:100%}th,td{border:1px solid #d1d5db;padding:8px;text-align:left;font-size:12px}h2{margin-bottom:4px}</style></head><body><h2>${escapeHtml(session.course)} · Section ${escapeHtml(session.section || 'A')}</h2><table><thead><tr>${rows[0].map(cell => `<th>${escapeHtml(cell)}</th>`).join('')}</tr></thead><tbody>${tableRows || '<tr><td colspan="6">No students enrolled.</td></tr>'}</tbody></table></body></html>`)
      printWindow.document.close()
      printWindow.focus()
      printWindow.print()
      emitToast?.('Student sheet PDF opened for download')
      return
    }
    const workbook = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(rows), 'Students')
    XLSX.writeFile(workbook, `${filename}.${format}`, { bookType: format })
    emitToast?.(`Student sheet ${format.toUpperCase()} downloaded`)
  }, [emitToast, enrolledStudentsForSession, enrollmentRequests, session.course, session.section])

  const alerts = [
    { title: 'Attendance dip', detail: `${absent} students still pending`, tone: absent > 5 ? 'var(--color-amber)' : 'var(--color-accent)' },
    { title: 'QR refresh', detail: `Rotation ${rotation + 1} active`, tone: 'var(--color-purple)' },
    { title: 'Scan integrity', detail: `${Math.min(100, attendancePct + 10)}% stable`, tone: 'var(--color-accent)' },
  ]
  const quickActions = ['Sync roster', 'Send reminder', 'Lock room', 'Export summary']
  const controlRows = [
    { key: 'autoRotate', label: 'Auto QR rotation', active: toggles?.autoRotate ?? true },
    { key: 'alerts', label: 'Alert escalation', active: toggles?.alerts ?? true },
    { key: 'roomLock', label: 'Room lock', active: Boolean(roomLock) },
    { key: 'broadcast', label: 'Class broadcast', active: toggles?.broadcast ?? true },
  ]
  const aiRecommendations = [
    { title: 'Focus missing students', detail: `${absent} students are still unverified`, tone: 'var(--color-amber)' },
    { title: 'Late-checkin recovery', detail: `${late} students need reminder nudges`, tone: 'var(--color-purple)' },
    { title: 'QR coverage is healthy', detail: 'Token rotation is holding steady', tone: 'var(--color-accent)' },
  ]
  const engagementLeaders = [
    { name: 'Alice Thornton', score: 96, delta: '+12%' },
    { name: 'Marcus Okafor', score: 93, delta: '+9%' },
    { name: 'Priya Menon', score: 91, delta: '+7%' },
  ]
  const automationCards = [
    { label: 'Auto reminders', value: '84%', detail: '3 queued', tone: 'var(--color-accent)' },
    { label: 'Faculty sync', value: '96%', detail: 'stable', tone: 'var(--color-purple)' },
    { label: 'Room check', value: 'Ready', detail: 'all systems green', tone: 'var(--color-amber)' },
    { label: 'Risk shield', value: 'Low', detail: 'no critical alerts', tone: 'var(--color-red)' },
  ]
  const aiCommandCards = [
    { label: 'AI triage', value: '12', detail: 'pending tasks', tone: 'var(--color-accent)' },
    { label: 'Recovery', value: '4m', detail: 'avg. response', tone: 'var(--color-purple)' },
    { label: 'Risk shield', value: 'Low', detail: 'critical path clear', tone: 'var(--color-amber)' },
  ]
  const commandTiles = [
    { label: 'Session health', value: `${attendancePct}%`, tone: 'var(--color-accent)' },
    { label: 'Faculty sync', value: '96%', tone: 'var(--color-purple)' },
    { label: 'Room status', value: 'Secure', tone: 'var(--color-amber)' },
    { label: 'Alerts', value: `${alerts.length}`, tone: 'var(--color-red)' },
  ]
  const conciergeMetrics = [
    { label: 'On-time rate', value: `${onTimeRate}%`, tone: 'var(--color-accent)' },
    { label: 'Queue depth', value: `${late + absent}`, tone: 'var(--color-amber)' },
    { label: 'Risk index', value: `${Math.round(riskIndex)}%`, tone: 'var(--color-red)' },
    { label: 'Sync health', value: `${systemHealth.toFixed(0)}%`, tone: 'var(--color-purple)' },
  ]
  const classAgenda = [
    { time: '08:30', label: 'Entry check-in', status: 'Live' },
    { time: '08:45', label: 'Attendance sweep', status: 'Queued' },
    { time: '09:00', label: 'Lecture begins', status: 'Scheduled' },
    { time: '09:20', label: 'Mid-session recap', status: 'Recommended' },
  ]
  const campusPulse = [
    { label: 'Active rooms', value: '12', tone: 'var(--color-accent)' },
    { label: 'Avg. response', value: '2.4m', tone: 'var(--color-purple)' },
    { label: 'Alerts', value: '3', tone: 'var(--color-amber)' },
    { label: 'Escalations', value: '0', tone: 'var(--color-red)' },
  ]
  const executiveSuite = [
    { label: 'Required staffing', value: '7 / 8', detail: '1 on-call reserve', tone: 'var(--color-accent)' },
    { label: 'Compliance', value: '98.6%', detail: 'all checks cleared', tone: 'var(--color-purple)' },
    { label: 'Incident shield', value: 'Nominal', detail: '0 critical events', tone: 'var(--color-amber)' },
    { label: 'Responder SLA', value: '4m', detail: 'within target', tone: 'var(--color-red)' },
  ]
  const missionSignals = [
    { label: 'Network lock', value: 'Stable', detail: 'No packet loss', tone: 'var(--color-accent)' },
    { label: 'Identity checks', value: '99.2%', detail: 'Verified profiles', tone: 'var(--color-purple)' },
    { label: 'Access logs', value: '2.1k', detail: 'Scanned today', tone: 'var(--color-amber)' },
  ]
  const eventTimeline = [
    { time: '08:05', label: 'Faculty roster synced', tone: 'var(--color-accent)' },
    { time: '08:12', label: 'Late check-ins flagged', tone: 'var(--color-amber)' },
    { time: '08:24', label: 'Room lock audit passed', tone: 'var(--color-purple)' },
    { time: '08:41', label: 'Security sweep complete', tone: 'var(--color-red)' },
  ]
  const facultyStream = [
    { name: 'Dr. Elena Vasquez', note: 'Session steady · 2 min ago' },
    { name: 'Prof. James Nakamura', note: 'Export synced · 8 min ago' },
    { name: 'Dr. Amira Osei', note: 'Verified room check-in · 11 min ago' },
  ].filter(person => !instructorName || person.name === instructorName)
  const roadmap = [
    { label: 'Attendance optimization', progress: 84, note: 'Keep QR refresh cadence tight' },
    { label: 'Faculty follow-up', progress: 71, note: 'Late check-in reminders in queue' },
    { label: 'Classroom coverage', progress: 92, note: 'Room monitoring remains stable' },
  ]

  if (instructorName && !visibleSessions.length) {
    return (
      <div style={{ minHeight: 'calc(100dvh - 56px)', display: 'grid', placeItems: 'center', padding: 32 }}>
        <div className="glass-panel" style={{ maxWidth: 520, width: '100%', padding: 28, borderRadius: 22, textAlign: 'center' }}>
          <div style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--color-accent)', letterSpacing: '0.12em' }}>TEACHER WORKSPACE</div>
          <h1 style={{ margin: '10px 0 8px', fontSize: 26 }}>No sessions assigned</h1>
          <p style={{ margin: 0, color: 'var(--color-muted)', lineHeight: 1.6 }}>Your dashboard is private. Attendance sessions and QR codes will appear here when they are assigned to you.</p>
          <button type="button" className="action-button primary" onClick={() => setShowAddModal(true)} style={{ marginTop: 18 }}>Create session</button>
          {showAddModal && <AddSessionModal onAdd={handleAddSession} onClose={() => setShowAddModal(false)} />}
        </div>
      </div>
    )
  }

  return (
    <div className="teacher-layout" style={{ display: 'grid', gridTemplateColumns: '260px 1fr', minHeight: 'calc(100dvh - 56px)' }}>
      {showAddModal && <AddSessionModal onAdd={handleAddSession} onClose={() => setShowAddModal(false)} />}

      <aside style={{ borderRight: '1px solid var(--color-border)', background: theme === 'light' ? 'linear-gradient(180deg, rgba(255,255,255,0.96), rgba(238,244,255,0.96))' : 'linear-gradient(180deg, rgba(15, 23, 42, 0.98), rgba(10, 14, 23, 0.92))', padding: '20px 0', display: 'flex', flexDirection: 'column' }}>
        <div style={{ padding: '0 16px 16px', borderBottom: '1px solid var(--color-border)' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
            <p style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--color-muted)', letterSpacing: '0.1em', margin: 0 }}>ACTIVE SESSIONS</p>
            <button onClick={() => setShowAddModal(true)} style={{ display: 'flex', alignItems: 'center', gap: 5, padding: '4px 9px', borderRadius: 6, border: 'none', cursor: 'pointer', backgroundColor: 'rgba(0, 232, 122, 0.12)', color: 'var(--color-accent)', outline: '1px solid rgba(0,232,122,0.3)', fontSize: 11, fontWeight: 700, fontFamily: 'var(--font-display)', transition: 'all 0.15s' }}>
              <span style={{ fontSize: 15, lineHeight: 1 }}>+</span> Add
            </button>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            {!visibleSessions.length && <div style={{ padding: 10, color: 'var(--color-muted)', fontSize: 12 }}>No sessions assigned to this teacher.</div>}
            {visibleSessions.map(s => (
              <button key={s.id} onClick={() => handleSessionChange(s.id)} style={{ textAlign: 'left', padding: '10px 12px', borderRadius: 10, border: 'none', cursor: 'pointer', backgroundColor: activeSessionId === s.id ? 'rgba(0, 232, 122, 0.09)' : 'transparent', outline: activeSessionId === s.id ? '1px solid rgba(0,232,122,0.25)' : '1px solid transparent', transition: 'all 0.15s' }}>
                <div style={{ fontSize: 11, fontFamily: 'var(--font-mono)', color: 'var(--color-accent)', marginBottom: 3 }}>{s.course}</div>
                <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--color-text)', marginBottom: 2, lineHeight: 1.3 }}>{s.title}</div>
                <div style={{ fontSize: 11, color: 'var(--color-muted)' }}>{s.room}</div>
              </button>
            ))}
          </div>
        </div>

        <div style={{ padding: '16px', flex: 1 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 12 }}>
            <p style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--color-muted)', letterSpacing: '0.1em', margin: 0 }}>SESSION INFO</p>
            {instructorName && session.id !== 'no-session' && (isEditingRoom ? (
              <div style={{ display: 'flex', gap: 6 }}>
                <button type="button" className="action-button subtle" onClick={() => { setRoomDraft(session.room); setIsEditingRoom(false) }} style={{ padding: '5px 8px', fontSize: 11 }}>Cancel</button>
                <button type="button" className="action-button primary" onClick={() => void handleSaveRoom()} style={{ padding: '5px 8px', fontSize: 11 }}>Save</button>
              </div>
            ) : (
              <button type="button" className="action-button subtle" aria-label="Edit session room" onClick={() => setIsEditingRoom(true)} style={{ padding: '5px 8px', fontSize: 11 }}>Edit room</button>
            ))}
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {[['Instructor', session.instructor], ['Room', session.room], ['Secret code', session.joinCode || 'Not set'], ['Started', fmtShort(session.startTime)], ['Enrolled', String(session.totalEnrolled)]].map(([label, value]) => (
              <div key={String(label)}>
                <div style={{ fontSize: 10, color: 'var(--color-muted)', fontFamily: 'var(--font-mono)', marginBottom: 2 }}>{String(label).toUpperCase()}</div>
                {label === 'Room' && isEditingRoom ? (
                  <input aria-label="Session room" value={roomDraft} onChange={event => setRoomDraft(event.target.value)} onKeyDown={event => { if (event.key === 'Enter') void handleSaveRoom(); if (event.key === 'Escape') { setRoomDraft(session.room); setIsEditingRoom(false) } }} style={{ width: '100%', boxSizing: 'border-box', padding: '8px 10px', borderRadius: 8, border: '1px solid var(--color-border-bright)', background: 'var(--control-bg)', color: 'var(--control-text)' }} />
                ) : (
                  <div style={{ fontSize: 13, color: 'var(--color-subtle)', fontWeight: 500 }}>{String(value)}</div>
                )}
              </div>
            ))}
          </div>
          <div style={{ marginTop: 18, paddingTop: 14, borderTop: '1px solid var(--color-border)' }}>
            <p style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--color-muted)', letterSpacing: '0.1em', margin: '0 0 10px' }}>ENROLLED STUDENTS</p>
            {enrolledStudents.filter(profile => profile.enrolledCourses.includes(session.course)).map(profile => (
              <div key={profile.studentId} style={{ padding: 10, borderRadius: 10, background: theme === 'light' ? 'rgba(255,255,255,0.72)' : 'rgba(15,23,42,0.7)', border: '1px solid var(--color-border)' }}>
                <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--color-text)' }}>{profile.name}</div>
                <div style={{ fontSize: 11, color: 'var(--color-muted)', marginTop: 3 }}>{profile.studentId}</div>
                <div style={{ fontSize: 11, color: 'var(--color-subtle)', marginTop: 6 }}>{profile.email}</div>
              </div>
            ))}
            {!enrolledStudents.some(profile => profile.enrolledCourses.includes(session.course)) && (
              <div style={{ fontSize: 11, color: 'var(--color-muted)' }}>No student profile linked to this course yet.</div>
            )}
          </div>
        </div>

        <div style={{ padding: 16, borderTop: '1px solid var(--color-border)' }}>
          <button onClick={() => setIsActive(v => {
            const next = !v
            playTone(next ? 'success' : 'warning', soundEnabled)
            return next
          })} style={{ width: '100%', padding: '10px', borderRadius: 10, border: 'none', cursor: 'pointer', fontWeight: 600, fontSize: 13, backgroundColor: isActive ? 'rgba(244,63,94,0.1)' : 'rgba(0,232,122,0.08)', color: isActive ? '#f43f5e' : 'var(--color-accent)', outline: isActive ? '1px solid rgba(244,63,94,0.3)' : '1px solid rgba(0,232,122,0.25)', transition: 'all 0.15s' }}>
            {isActive ? '⏸ Pause Session' : '▶ Resume Session'}
          </button>
          <button onClick={() => {
            setIsActive(false)
            setIsCourseFinished(true)
            emitToast?.(`${session.course} course marked finished`, 'success')
          }} disabled={isCourseFinished} style={{ width: '100%', marginTop: 8, padding: '10px', borderRadius: 10, border: '1px solid rgba(0,232,122,0.28)', cursor: isCourseFinished ? 'not-allowed' : 'pointer', fontWeight: 600, fontSize: 13, backgroundColor: isCourseFinished ? 'rgba(148,163,184,0.08)' : 'rgba(0,232,122,0.1)', color: isCourseFinished ? 'var(--color-muted)' : 'var(--color-accent)', opacity: isCourseFinished ? 0.7 : 1 }}>
            {isCourseFinished ? '✓ Course Finished' : 'Finish Course'}
          </button>
        </div>
      </aside>

      <main style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 20, overflowY: 'auto' }}>
        <div className="top-panel" style={{ order: -2, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16, padding: '20px 22px', borderRadius: 24, background: theme === 'light' ? 'linear-gradient(135deg, rgba(255,255,255,0.96), rgba(233,242,255,0.96))' : 'linear-gradient(135deg, rgba(18, 22, 38, 0.96), rgba(15, 18, 30, 0.82))', border: '1px solid var(--color-border)', boxShadow: theme === 'light' ? '0 20px 40px rgba(31,41,55,0.08)' : '0 30px 80px rgba(2, 8, 23, 0.45)' }}>
          <div>
            <div style={{ fontSize: 11, fontFamily: 'var(--font-mono)', color: 'var(--color-accent)', letterSpacing: '0.14em', marginBottom: 10 }}>CLASS OPERATIONS</div>
            <h1 style={{ margin: 0, fontSize: 28, lineHeight: 1.1, letterSpacing: '-0.06em' }}>{session.title}</h1>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
            <span className="status-badge active">{isActive ? 'Live check-ins' : 'Paused'}</span>
            <span className="status-badge neutral">{session.course}</span>
            <button type="button" className="action-button subtle" onClick={() => setShowEnrolledSheet(value => !value)} style={{ padding: '8px 12px', borderRadius: 9 }}>
              {showEnrolledSheet ? 'Hide enrolled sheet' : 'Enrolled student sheet'}
            </button>
            <button type="button" className="action-button primary" onClick={() => setShowAttendanceSheet(value => !value)} style={{ padding: '8px 12px', borderRadius: 9 }}>
              {showAttendanceSheet ? 'Hide attendance sheet' : 'View attendance sheet'}
            </button>
          </div>
        </div>

        {visibleProblemRequests.length > 0 && <div className="glass-panel" style={{ borderRadius: 22, padding: 18, borderColor: 'rgba(251,191,36,0.3)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginBottom: 14, flexWrap: 'wrap' }}>
            <div>
              <div style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--color-amber)', letterSpacing: '0.12em' }}>STUDENT REQUESTS</div>
              <div style={{ fontSize: 18, fontWeight: 700, marginTop: 4 }}>Problems to review</div>
            </div>
            <span className="status-badge neutral">{visibleProblemRequests.length} request{visibleProblemRequests.length === 1 ? '' : 's'}</span>
          </div>
          <div style={{ display: 'grid', gap: 10 }}>
            {visibleProblemRequests.map(request => (
              <div key={request.id} style={{ padding: 12, borderRadius: 12, border: '1px solid var(--color-border)', background: theme === 'light' ? 'rgba(255,255,255,0.78)' : 'rgba(15,23,42,0.68)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                  <div><strong>{request.studentName}</strong><div style={{ fontSize: 11, color: 'var(--color-muted)', marginTop: 3 }}>{request.studentId} · {request.course}</div></div>
                  <span className="status-badge active">{request.status}</span>
                </div>
                <div style={{ fontSize: 12, color: 'var(--color-muted)', marginTop: 10 }}>{request.type}{request.date ? ` · ${request.date}` : ''}</div>
                <div style={{ fontSize: 13, lineHeight: 1.6, marginTop: 6 }}>{request.reason}</div>
                {request.fileName && <div style={{ fontSize: 11, color: 'var(--color-accent)', marginTop: 8 }}>Attachment: {request.fileName}</div>}
              </div>
            ))}
          </div>
        </div>}

        {visibleEnrollmentRequests.length > 0 && <div className="glass-panel" style={{ borderRadius: 22, padding: 18, borderColor: 'rgba(251,191,36,0.3)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginBottom: 14, flexWrap: 'wrap' }}>
            <div><div style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--color-amber)', letterSpacing: '0.12em' }}>ENROLLMENT APPROVALS</div><div style={{ fontSize: 18, fontWeight: 700, marginTop: 4 }}>Student enrollment requests</div></div>
            <span className="status-badge neutral">{visibleEnrollmentRequests.filter(request => request.status === 'pending').length} pending</span>
          </div>
          <div style={{ display: 'grid', gap: 10 }}>
            {visibleEnrollmentRequests.map(request => <div key={request.id} style={{ display: 'grid', gap: 10, padding: 12, borderRadius: 12, border: '1px solid var(--color-border)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}><div><strong>{request.studentName}</strong><div style={{ fontSize: 11, color: 'var(--color-muted)', marginTop: 3 }}>{request.studentId} · {request.course} · Section {request.section} · {request.courseTitle}</div></div><span style={{ color: request.isCrossDept ? '#d97706' : 'var(--color-muted)', fontSize: 12 }}>{request.isCrossDept ? `Cross-department (${request.studentDepartment})` : request.studentDepartment}</span></div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}><span className="status-badge" style={{ color: request.status === 'approved' ? '#15803d' : request.status === 'rejected' ? '#dc2626' : '#b45309', borderColor: request.status === 'approved' ? '#16a34a' : request.status === 'rejected' ? '#dc2626' : '#d97706' }}>{request.status.toUpperCase()}</span>{request.status === 'pending' && <div style={{ display: 'flex', gap: 8 }}><button type="button" className="action-button primary" onClick={() => onReviewEnrollment(request.id, 'approved')}>Approve</button><button type="button" className="action-button subtle" onClick={() => onReviewEnrollment(request.id, 'rejected')}>Reject</button></div>}</div>
            </div>)}
          </div>
        </div>}

        {showEnrolledSheet && <div className="glass-panel" style={{ borderRadius: 22, padding: 18 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginBottom: 14, flexWrap: 'wrap' }}>
            <div><div style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--color-accent)', letterSpacing: '0.12em' }}>STUDENT SHEET</div><div style={{ fontSize: 18, fontWeight: 700, marginTop: 4 }}>{session.course} · Section {session.section || 'A'}</div></div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button type="button" className="action-button subtle" onClick={() => handleExportEnrolledStudents('pdf')} style={{ padding: '8px 12px', borderRadius: 9 }}>Download PDF</button>
              <button type="button" className="action-button subtle" onClick={() => handleExportEnrolledStudents('csv')} style={{ padding: '8px 12px', borderRadius: 9 }}>Download CSV</button>
              <button type="button" className="action-button primary" onClick={() => handleExportEnrolledStudents('xlsx')} style={{ padding: '8px 12px', borderRadius: 9 }}>Download Excel</button>
            </div>
          </div>
          {enrolledStudentsForSession.length ? <div style={{ display: 'grid', gap: 8 }}>{enrolledStudentsForSession.map(student => <div key={student.studentId} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '10px 12px', borderRadius: 10, border: '1px solid var(--color-border)', flexWrap: 'wrap' }}><span><strong>{student.name}</strong><small style={{ display: 'block', color: 'var(--color-muted)', marginTop: 3 }}>{student.studentId} · {student.email}</small></span><span style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--color-accent)', fontSize: 12 }}>ACTIVE · Section {enrollmentRequests.find(request => request.studentId === student.studentId && request.course === session.course && request.status === 'approved')?.section || session.section || 'A'}<button type="button" className="action-button subtle" onClick={() => onRemoveEnrolledStudent(student.studentId, session.course)} style={{ padding: '5px 8px', borderRadius: 7, color: '#dc2626' }}>Remove</button></span></div>)}</div> : <div style={{ fontSize: 12, color: 'var(--color-muted)' }}>No approved students are enrolled in this course yet.</div>}
        </div>}

        {showAttendanceSheet && <div className="glass-panel" style={{ borderRadius: 22, padding: 18, borderColor: isCourseFinished ? 'rgba(0,232,122,0.3)' : 'var(--color-border)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginBottom: 14, flexWrap: 'wrap' }}>
              <div>
                <div style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--color-accent)', letterSpacing: '0.12em' }}>{isCourseFinished ? 'COURSE COMPLETED' : 'ATTENDANCE TOTALS'}</div>
                <div style={{ fontSize: 18, fontWeight: 700, marginTop: 4 }}>Student attendance sheet</div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <span className="status-badge neutral">{enrolledCount} enrolled</span>
                <span className="status-badge active">{isCourseFinished ? 'Final summary' : 'Live totals'}</span>
              </div>
            </div>
            {finishedTotals.length ? (
              <div style={{ display: 'grid', gap: 8 }}>
                {finishedTotals.map(({ student, present: totalPresent, late: totalLate, absent: totalAbsent, total: totalDays, isEnrolled }) => (
                  <div key={student.studentId} style={{ display: 'grid', gridTemplateColumns: '1.4fr repeat(4, minmax(70px, 0.6fr))', gap: 10, alignItems: 'center', padding: 12, borderRadius: 12, border: '1px solid var(--color-border)', background: theme === 'light' ? 'rgba(255,255,255,0.78)' : 'rgba(15,23,42,0.68)' }}>
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
                        <div style={{ fontSize: 13, fontWeight: 700 }}>{student.name}</div>
                        {isEnrolled && <span style={{ fontSize: 9, fontFamily: 'var(--font-mono)', color: 'var(--color-accent)', border: '1px solid rgba(0,232,122,0.3)', borderRadius: 999, padding: '2px 6px' }}>ENROLLED</span>}
                      </div>
                      <div style={{ fontSize: 11, color: 'var(--color-muted)', marginTop: 3 }}>{student.studentId}</div>
                    </div>
                    <div><div style={{ fontSize: 10, color: 'var(--color-muted)' }}>Present</div><strong style={{ color: 'var(--color-accent)' }}>{totalPresent}</strong></div>
                    <div><div style={{ fontSize: 10, color: 'var(--color-muted)' }}>Late</div><strong style={{ color: 'var(--color-amber)' }}>{totalLate}</strong></div>
                    <div><div style={{ fontSize: 10, color: 'var(--color-muted)' }}>Absent</div><strong style={{ color: 'var(--color-red)' }}>{totalAbsent}</strong></div>
                    <div><div style={{ fontSize: 10, color: 'var(--color-muted)' }}>Total days</div><strong>{totalDays}</strong></div>
                  </div>
                ))}
              </div>
            ) : (
              <div style={{ fontSize: 12, color: 'var(--color-muted)' }}>No enrolled students have been linked to this course.</div>
            )}
          </div>}

        <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 0.8fr', gap: 16 }}>
          <div className="glass-panel" style={{ borderRadius: 22, padding: 18 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <div>
                <div style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--color-muted)', letterSpacing: '0.12em' }}>LIVE ATTENDANCE</div>
                <div style={{ fontSize: 18, fontWeight: 700, letterSpacing: '-0.04em' }}>Students checking in now</div>
              </div>
              <span className="status-badge active">{attendees.length} total</span>
            </div>
            <div style={{ display: 'grid', gap: 8 }}>
              {attendees.slice(0, 6).map(student => (
                <div key={student.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '9px 10px', borderRadius: 10, border: '1px solid var(--color-border)', background: theme === 'light' ? 'rgba(255,255,255,0.8)' : 'rgba(15,23,42,0.72)' }}>
                  <div>
                    <div style={{ fontSize: 13, fontWeight: 600 }}>{student.name}</div>
                    <div style={{ fontSize: 11, color: 'var(--color-muted)', fontFamily: 'var(--font-mono)' }}>{student.studentId}</div>
                  </div>
                  <span style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: student.status === 'present' ? 'var(--color-accent)' : 'var(--color-amber)', textTransform: 'uppercase' }}>{student.status}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="glass-panel" style={{ borderRadius: 22, padding: 18 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <div>
                <div style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--color-muted)', letterSpacing: '0.12em' }}>CLASS REPORTS</div>
                <div style={{ fontSize: 18, fontWeight: 700, letterSpacing: '-0.04em' }}>Export panel</div>
              </div>
              <span className="status-badge neutral">CSV · XLSX · PDF</span>
            </div>
            <div style={{ display: 'grid', gap: 8 }}>
              <button onClick={() => handleExportReport('csv')} className="action-button subtle" style={{ width: '100%', justifyContent: 'center' }}>Download CSV</button>
              <button onClick={() => handleExportReport('xlsx')} className="action-button primary" style={{ width: '100%', justifyContent: 'center' }}>Download XLSX</button>
              <button onClick={() => handleExportReport('pdf')} className="action-button subtle" style={{ width: '100%', justifyContent: 'center' }}>Generate PDF</button>
            </div>
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1.1fr 0.9fr', gap: 16 }}>
          <div className="glass-panel" style={{
            borderRadius: 18,
            padding: 20,
            background: theme === 'dark'
              ? 'linear-gradient(145deg, rgba(0,232,122,0.09), transparent 48%), #0d1723'
              : 'linear-gradient(145deg, rgba(22,163,74,0.08), transparent 48%), #ffffff',
            color: theme === 'dark' ? '#edf3ff' : '#000000',
            border: theme === 'dark' ? '1px solid rgba(0,232,122,0.2)' : '1px solid rgba(22,163,74,0.2)',
            boxShadow: theme === 'dark' ? '0 18px 48px rgba(0,0,0,0.2)' : '0 18px 48px rgba(15,23,42,0.07)',
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, marginBottom: 18 }}>
              <div>
                <div style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--color-accent)', letterSpacing: '0.12em', fontWeight: 700 }}>MANUAL OVERRIDE</div>
                <div style={{ marginTop: 4, fontSize: 19, fontWeight: 750, letterSpacing: '-0.02em' }}>Late or absent marking</div>
                <div style={{ marginTop: 4, fontSize: 12, color: theme === 'dark' ? 'var(--color-muted)' : '#000000' }}>Record an attendance exception</div>
              </div>
              <span style={{ flexShrink: 0, padding: '6px 9px', borderRadius: 999, border: '1px solid var(--color-border)', background: 'var(--color-surface-2)', color: theme === 'dark' ? 'var(--color-subtle)' : '#000000', fontSize: 10, fontWeight: 700, letterSpacing: '0.04em' }}>TEACHER ACTION</span>
            </div>
            <div style={{ display: 'grid', gap: 14 }}>
              <label style={{ display: 'grid', gap: 7 }}>
                <span style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: theme === 'dark' ? 'var(--color-muted)' : '#000000', letterSpacing: '0.08em', fontWeight: 700 }}>STUDENT ID</span>
                <input value={manualStudentId} onChange={e => setManualStudentId(normalizeStudentId(e.target.value))} style={{ width: '100%', boxSizing: 'border-box', background: theme === 'dark' ? 'rgba(4,10,18,0.72)' : '#f8fafc', border: '1px solid var(--color-border-bright)', color: theme === 'dark' ? 'var(--color-text)' : '#000000', borderRadius: 9, padding: '12px 13px', fontFamily: 'var(--font-mono)', fontSize: 14, fontWeight: 600 }} />
              </label>
              <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,0.9fr) minmax(0,1.1fr)', gap: 12 }}>
                <div style={{ display: 'grid', gap: 7 }}>
                  <span style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: theme === 'dark' ? 'var(--color-muted)' : '#000000', letterSpacing: '0.08em', fontWeight: 700 }}>STATUS</span>
                  <div role="group" aria-label="Attendance status" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 4, padding: 4, borderRadius: 10, border: '1px solid var(--color-border)', background: theme === 'dark' ? 'rgba(4,10,18,0.58)' : '#f1f5f9' }}>
                    {(['present', 'late'] as const).map(status => {
                      const selected = manualStatus === status
                      const statusColor = status === 'present' ? '#16a34a' : '#d97706'
                      return (
                        <button key={status} type="button" aria-pressed={selected} onClick={() => setManualStatus(status)} style={{ minWidth: 0, minHeight: 38, padding: '7px 8px', border: selected ? `1px solid ${statusColor}55` : '1px solid transparent', borderRadius: 7, background: selected ? theme === 'dark' ? `${statusColor}24` : `${statusColor}14` : 'transparent', color: selected ? statusColor : theme === 'dark' ? 'var(--color-muted)' : '#000000', fontSize: 12, fontWeight: 700, cursor: 'pointer', textTransform: 'capitalize' }}>
                          {status}
                        </button>
                      )
                    })}
                  </div>
                </div>
                <label style={{ display: 'grid', gap: 7 }}>
                  <span style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: theme === 'dark' ? 'var(--color-muted)' : '#000000', letterSpacing: '0.08em', fontWeight: 700 }}>REASON</span>
                  <input value={manualReason} onChange={e => setManualReason(e.target.value)} style={{ width: '100%', boxSizing: 'border-box', minHeight: 48, background: theme === 'dark' ? 'rgba(4,10,18,0.72)' : '#f8fafc', border: '1px solid var(--color-border-bright)', color: theme === 'dark' ? 'var(--color-text)' : '#000000', borderRadius: 9, padding: '11px 12px', fontSize: 12 }} />
                </label>
              </div>
              <button onClick={handleManualOverride} className="action-button primary" style={{
                width: '100%',
                minHeight: 44,
                justifyContent: 'center',
                gap: 8,
                background: theme === 'dark' ? 'var(--color-accent)' : '#000000',
                color: theme === 'dark' ? '#052e1b' : '#ffffff',
                border: theme === 'dark' ? '1px solid var(--color-accent)' : '1px solid #000000',
                fontWeight: 800,
              }}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true"><path d="M5 12.5 9.5 17 19 7.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
                Mark attendance
              </button>
            </div>
          </div>

          <div className="glass-panel" style={{ borderRadius: 22, padding: 18 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <div>
                <div style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--color-muted)', letterSpacing: '0.12em' }}>ATTENDANCE ANALYTICS</div>
                <div style={{ fontSize: 18, fontWeight: 700, letterSpacing: '-0.04em' }}>Weekly trend</div>
              </div>
              <span className="status-badge active">Risk flagged</span>
            </div>
            <AttendanceTrendChart values={trendSeries} />
          </div>
        </div>

        <div className="hero-strip glass-panel" style={{ display: 'grid', gridTemplateColumns: '1.2fr 0.8fr', gap: 18, padding: 20, borderRadius: 22 }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <span className="status-badge active">Operations online</span>
              <span className="route-badge">Session health stable</span>
            </div>
            <div style={{ fontSize: 26, fontWeight: 700, letterSpacing: '-0.06em', lineHeight: 1.1 }}>{session.title}</div>
            <div style={{ fontSize: 13, color: 'var(--color-muted)', lineHeight: 1.7 }}>
              Real-time attendance orchestration for live classroom check-ins, automated verification, and instructor-aware session monitoring.
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              {capabilityChips.map(chip => (
                <span key={chip} className="feature-chip">{chip}</span>
              ))}
            </div>
          </div>

          <div className="hero-probe" style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10 }}>
            <div className="probe-box"><span>Token</span><strong>{rotation + 1}</strong></div>
            <div className="probe-box"><span>Latency</span><strong>{Math.max(1, Math.round((Date.now() - session.startTime.getTime()) / 60000))}m</strong></div>
            <div className="probe-box"><span>Students</span><strong>{total}</strong></div>
            <div className="probe-box"><span>Coverage</span><strong>{attendancePct}%</strong></div>
          </div>
        </div>

        <div className="qr-session-panel" style={{ order: -1, display: 'grid', gridTemplateColumns: '340px 1fr', gap: 20, flex: 1 }}>
          <div className="glass-panel" style={{ borderRadius: 24, padding: 24, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 20 }}>
            <div style={{ width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <div style={{ fontSize: 11, fontFamily: 'var(--font-mono)', color: 'var(--color-accent)', letterSpacing: '0.12em', textTransform: 'uppercase' }}>Subject</div>
                <div style={{ fontSize: 12, fontFamily: 'var(--font-mono)', color: 'var(--color-muted)', letterSpacing: '0.06em' }}>{session.course}</div>
                <div style={{ fontSize: 20, fontWeight: 700, letterSpacing: '-0.04em' }}>{session.title}</div>
              </div>
              <CountdownRing seconds={countdown} total={QR_INTERVAL} />
            </div>

            <div style={{ position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              {isActive && <div className="pulse-ring" style={{ position: 'absolute', inset: -12, borderRadius: 20, border: '2px solid var(--color-accent)', pointerEvents: 'none' }} />}
              <div className="qr-shell" style={{ padding: 12, background: theme === 'light' ? 'linear-gradient(145deg, #ffffff, #eaf4ff)' : 'linear-gradient(145deg, rgba(15,23,42,0.96), rgba(9,14,24,0.96))', borderRadius: 18, filter: isActive ? 'none' : 'grayscale(1) opacity(0.5)', transition: 'filter 0.3s', boxShadow: theme === 'light' ? '0 18px 40px rgba(59, 130, 246, 0.18)' : '0 18px 40px rgba(2, 6, 23, 0.45)' }}>
                <QRCanvas token={displayedToken} size={220} onReady={c => setQrCanvas(c)} />
              </div>
            </div>

            {isActive ? (
              <div style={{ textAlign: 'center' }}>
                <div style={{ fontSize: 11, color: 'var(--color-muted)', fontFamily: 'var(--font-mono)', marginBottom: 6 }}>{offlineMode ? 'OFFLINE QR ACTIVE' : 'REFRESHES IN'}</div>
                {offlineMode ? (
                  <div style={{ fontSize: 18, fontWeight: 700, fontFamily: 'var(--font-mono)', color: 'var(--color-amber)' }}>VALID FOR 24 HOURS</div>
                ) : (
                  <>
                    <div style={{ fontSize: 28, fontWeight: 700, fontFamily: 'var(--font-mono)', color: countdown <= 5 ? '#f43f5e' : 'var(--color-accent)' }}>0:{String(countdown).padStart(2, '0')}</div>
                    <div style={{ fontSize: 10, color: 'var(--color-muted)', fontFamily: 'var(--font-mono)', marginTop: 6 }}>TOKEN #{rotation + 1} · ROTATION {String(rotation).padStart(3, '0')}</div>
                  </>
                )}
              </div>
            ) : (
              <div style={{ textAlign: 'center', padding: '12px 20px', backgroundColor: 'rgba(244,63,94,0.08)', borderRadius: 12, border: '1px solid rgba(244,63,94,0.2)' }}>
                <div style={{ fontSize: 13, color: '#f43f5e', fontWeight: 600 }}>Session Paused</div>
                <div style={{ fontSize: 11, color: 'var(--color-muted)', marginTop: 4 }}>QR rotation suspended</div>
              </div>
            )}

            <div className="token-box" style={{ width: '100%' }}>
              <div style={{ fontSize: 9, fontFamily: 'var(--font-mono)', color: 'var(--color-muted)', marginBottom: 4 }}>CURRENT TOKEN</div>
              <div style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--color-subtle)', wordBreak: 'break-all', lineHeight: 1.6 }}>{displayedToken}</div>
            </div>

            <div style={{ width: '100%', marginTop: 10, textAlign: 'center', fontSize: 11, color: 'var(--color-muted)' }}>{offlineMode ? 'Offline QR · rotates every 5 seconds · downloads disabled' : 'Live QR · expires every 5 seconds · downloads disabled'}</div>
            <button type="button" onClick={() => {
              const next = !offlineMode
              if (next) setOfflineToken(generateOfflineToken(session.id, session.instructor, session.course))
              setCountdown(QR_INTERVAL)
              setOfflineMode(next)
              setScanToast(next ? 'Offline QR enabled; token rotation continues' : 'Live QR restored')
              setTimeout(() => setScanToast(null), 2200)
            }} className="action-button subtle" style={{ width: '100%', marginTop: 8 }}>{offlineMode ? 'Use Live QR' : 'Offline QR'}</button>
          </div>

          <div className="glass-panel" style={{ borderRadius: 24, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
            <div style={{ display: 'flex', borderBottom: '1px solid var(--color-border)', padding: '0 20px', gap: 12, alignItems: 'center' }}>
              {(['roster', 'analytics'] as const).map(t => (
                <button key={t} onClick={() => setTab(t)} style={{ padding: '14px 0', border: 'none', background: 'none', cursor: 'pointer', fontSize: 13, fontWeight: 600, color: tab === t ? 'var(--color-text)' : 'var(--color-muted)', borderBottom: tab === t ? '2px solid var(--color-accent)' : '2px solid transparent', marginBottom: -1, transition: 'all 0.15s' }}>
                  {t === 'roster' ? 'Attendance Roster' : 'Analytics'}
                </button>
              ))}
              {tab === 'roster' && (
                <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 8 }}>
                  <input
                    aria-label="Search students"
                    placeholder="Search..."
                    value={searchQuery}
                    onChange={e => setSearchQuery(e.target.value)}
                    style={{ width: 140, background: 'rgba(148,163,184,0.04)', border: '1px solid var(--color-border)', borderRadius: 8, color: 'var(--color-text)', padding: '7px 9px', fontSize: 12, outline: 'none' }}
                  />
                  <div style={{ display: 'flex', alignItems: 'center', gap: 4, background: 'rgba(148,163,184,0.04)', border: '1px solid var(--color-border)', borderRadius: 8, padding: 4 }}>
                    {(['all', 'present', 'late'] as const).map(option => (
                      <button key={option} onClick={() => setStatusFilter(option)} style={{ border: 'none', borderRadius: 6, padding: '5px 7px', cursor: 'pointer', background: statusFilter === option ? 'rgba(0,232,122,0.12)' : 'transparent', color: statusFilter === option ? 'var(--color-accent)' : 'var(--color-muted)', fontSize: 11, fontWeight: 600, textTransform: 'capitalize' }}>
                        {option}
                      </button>
                    ))}
                  </div>
                  <span className="status-badge neutral" style={{ padding: '6px 10px' }}>{filteredAttendees.length} shown</span>
                </div>
              )}
            </div>

            {tab === 'roster' ? (
              <div style={{ overflowY: 'auto', flex: 1 }}>
                <div style={{ display: 'grid', gridTemplateColumns: '40px 1fr 130px 100px 80px', padding: '12px 20px', borderBottom: '1px solid var(--color-border)', position: 'sticky', top: 0, background: 'rgba(17,18,32,0.85)', backdropFilter: 'blur(14px)' }}>
                  {['#', 'Student', 'ID', 'Check-in', 'Status'].map(h => (
                    <div key={h} style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: theme === 'light' ? '#ffffff' : 'var(--color-muted)', letterSpacing: '0.08em' }}>{h.toUpperCase()}</div>
                  ))}
                </div>
                {filteredAttendees.map((a, i) => (
                  <div key={a.id} className={a.id === justAdded ? 'slide-in' : ''} style={{ display: 'grid', gridTemplateColumns: '40px 1fr 130px 100px 80px', padding: '11px 20px', borderBottom: '1px solid var(--color-border)', backgroundColor: a.id === justAdded ? 'var(--color-accent-dim)' : 'transparent', transition: 'background-color 1s' }}>
                    <div style={{ fontSize: 11, fontFamily: 'var(--font-mono)', color: 'var(--color-muted)' }}>{String(i + 1).padStart(2, '0')}</div>
                    <div>
                      <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--color-text)', marginBottom: 1 }}>{a.name}</div>
                      <div style={{ fontSize: 11, color: 'var(--color-muted)' }}>{a.email}</div>
                    </div>
                    <div style={{ fontSize: 11, fontFamily: 'var(--font-mono)', color: 'var(--color-subtle)', display: 'flex', alignItems: 'center' }}>{a.studentId}</div>
                    <div style={{ fontSize: 11, fontFamily: 'var(--font-mono)', color: 'var(--color-subtle)', display: 'flex', alignItems: 'center' }}>{fmt(a.checkInTime)}</div>
                    <div style={{ display: 'flex', alignItems: 'center' }}>
                      <span style={{ fontSize: 10, fontFamily: 'var(--font-mono)', fontWeight: 500, padding: '3px 8px', borderRadius: 6, backgroundColor: a.status === 'present' ? 'var(--color-accent-dim)' : 'rgba(245,158,11,0.12)', color: a.status === 'present' ? 'var(--color-accent)' : 'var(--color-amber)', border: `1px solid ${a.status === 'present' ? 'rgba(0,232,122,0.3)' : 'rgba(245,158,11,0.3)'}` }}>
                        {a.status.toUpperCase()}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 20 }}>
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 10 }}>
                    <span style={{ fontSize: 13, fontWeight: 600 }}>Attendance Rate</span>
                    <span style={{ fontSize: 13, fontFamily: 'var(--font-mono)', color: 'var(--color-accent)' }}>{attendancePct}%</span>
                  </div>
                  <div style={{ height: 10, backgroundColor: 'var(--color-border)', borderRadius: 999, overflow: 'hidden' }}>
                    <div style={{ height: '100%', width: `${attendancePct}%`, background: 'linear-gradient(90deg, var(--color-purple), var(--color-accent))', borderRadius: 999, transition: 'width 0.5s ease' }} />
                  </div>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  {[
                    { label: 'On Time', count: present, color: 'var(--color-accent)' },
                    { label: 'Late', count: late, color: 'var(--color-amber)' },
                    { label: 'Absent', count: absent, color: 'var(--color-red)' },
                  ].map(({ label, count, color }) => (
                    <div key={label}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
                        <span style={{ fontSize: 12, color: 'var(--color-subtle)' }}>{label}</span>
                        <span style={{ fontSize: 12, fontFamily: 'var(--font-mono)', color }}>{count}</span>
                      </div>
                      <div style={{ height: 4, backgroundColor: 'var(--color-border)', borderRadius: 2, overflow: 'hidden' }}>
                        <div style={{ height: '100%', width: `${(count / session.totalEnrolled) * 100}%`, backgroundColor: color, borderRadius: 2, transition: 'width 0.5s ease' }} />
                      </div>
                    </div>
                  ))}
                </div>

                <div>
                  <p style={{ fontSize: 11, fontFamily: 'var(--font-mono)', color: 'var(--color-muted)', letterSpacing: '0.08em', marginBottom: 14 }}>CHECK-IN TIMELINE</p>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {attendees.slice(0, 8).map(a => {
                      const elapsed = (a.checkInTime.getTime() - session.startTime.getTime()) / 60000
                      return (
                        <div key={a.id} style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                          <span style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--color-muted)', width: 50, textAlign: 'right', flexShrink: 0 }}>+{Math.abs(Math.round(elapsed))}m</span>
                          <div style={{ flex: 1, height: 2, backgroundColor: 'var(--color-border)', borderRadius: 1, position: 'relative' }}>
                            <div style={{ position: 'absolute', left: `${Math.min(100, Math.max(0, (elapsed / 30) * 100))}%`, width: 6, height: 6, borderRadius: '50%', backgroundColor: a.status === 'present' ? 'var(--color-accent)' : 'var(--color-amber)', top: -2 }} />
                          </div>
                          <span style={{ fontSize: 11, color: 'var(--color-subtle)', width: 120, flexShrink: 0 }}>{a.name.split(' ')[0]} {a.name.split(' ')[1]?.[0]}.</span>
                        </div>
                      )
                    })}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        {!instructorName && <>
        <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 0.8fr', gap: 16 }}>
          <div className="glass-panel" style={{ borderRadius: 22, padding: 18 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <div>
                <div style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--color-muted)', letterSpacing: '0.12em' }}>AI COMMAND</div>
                <div style={{ fontSize: 18, fontWeight: 700, letterSpacing: '-0.04em' }}>Executive overview</div>
              </div>
              <span className="status-badge active">Operational</span>
            </div>
            <div className="intel-grid">
              {aiCommandCards.map(card => (
                <div key={card.label} className="intel-card" style={{ ['--tone' as any]: card.tone }}>
                  <span>{card.label}</span>
                  <strong>{card.value}</strong>
                  <small>{card.detail}</small>
                </div>
              ))}
            </div>
          </div>

          <div className="glass-panel" style={{ borderRadius: 22, padding: 18 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <div>
                <div style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--color-muted)', letterSpacing: '0.12em' }}>LIVE SIGNAL</div>
                <div style={{ fontSize: 18, fontWeight: 700, letterSpacing: '-0.04em' }}>System pulse</div>
              </div>
              <span className="status-badge neutral">{alerts.length} alerts</span>
            </div>
            <div className="command-ribbon">
              {commandTiles.map(tile => (
                <div key={tile.label} className="command-tile" style={{ ['--tone' as any]: tile.tone }}>
                  <span>{tile.label}</span>
                  <strong>{tile.value}</strong>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 12 }}>
          {conciergeMetrics.map(tile => (
            <div key={tile.label} className="metric-card soft-glow" style={{ ['--tone' as any]: tile.tone }}>
              <div className="metric-label">{tile.label.toUpperCase()}</div>
              <div className="metric-value" style={{ color: tile.tone }}>{tile.value}</div>
              <div className="metric-sub">Live signal</div>
            </div>
          ))}
        </div>
        </>}

        <div style={{ display: 'grid', gridTemplateColumns: '1.1fr 0.9fr', gap: 16 }}>
          <div className="glass-panel" style={{ borderRadius: 22, padding: 18 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <div>
                <div style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--color-muted)', letterSpacing: '0.12em' }}>ALERT CENTER</div>
                <div style={{ fontSize: 18, fontWeight: 700, letterSpacing: '-0.04em' }}>System notifications</div>
              </div>
              <span className="status-badge neutral">{alerts.length} items</span>
            </div>
            <div className="alert-list">
              {alerts.map(alert => (
                <div key={alert.title} className="alert-item">
                  <span className="insight-dot" style={{ background: alert.tone }} />
                  <div style={{ flex: 1 }}>
                    <div style={{ fontWeight: 600, color: 'var(--color-text)' }}>{alert.title}</div>
                    <div style={{ fontSize: 11, color: 'var(--color-muted)', fontFamily: 'var(--font-mono)' }}>{alert.detail}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="glass-panel" style={{ borderRadius: 22, padding: 18 }}>
            <div style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--color-muted)', letterSpacing: '0.12em', marginBottom: 12 }}>QUICK ACTIONS</div>
            <div className="control-stack">
              {quickActions.map(action => (
                <button key={action} className="control-button" onClick={() => void handleQuickAction(action)}>
                  {action === 'Lock room' && roomLock ? ownsRoomLock ? 'Unlock room' : 'Room occupied' : action}
                </button>
              ))}
            </div>
            {roomLock && <div role="status" style={{ marginTop: 12, padding: 11, borderRadius: 9, border: `1px solid ${ownsRoomLock ? 'rgba(0,232,122,0.28)' : 'rgba(245,158,11,0.35)'}`, background: ownsRoomLock ? 'var(--color-accent-dim)' : 'rgba(245,158,11,0.1)' }}>
              <div style={{ fontSize: 10, fontFamily: 'var(--font-mono)', fontWeight: 700, letterSpacing: '0.08em', color: ownsRoomLock ? 'var(--color-accent)' : 'var(--color-amber)' }}>{ownsRoomLock ? 'ROOM RESERVED FOR THIS CLASS' : 'ROOM ALREADY TAKEN'}</div>
              <div style={{ marginTop: 5, fontSize: 12, fontWeight: 700, color: 'var(--color-text)' }}>{roomLock.room} · {roomLock.course}</div>
              <div style={{ marginTop: 3, fontSize: 11, color: 'var(--color-muted)' }}>{roomLock.title} · {roomLock.teacher}</div>
            </div>}
            <div style={{ marginTop: 14, display: 'grid', gap: 8 }}>
              {controlRows.map(item => (
                <button key={item.key} onClick={() => item.key === 'roomLock' ? void toggleRoomLock() : onToggle?.(item.key)} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', padding: '9px 10px', borderRadius: 10, border: '1px solid var(--color-border)', background: item.active ? 'rgba(0, 232, 122, 0.08)' : 'rgba(148, 163, 184, 0.04)', color: 'var(--color-text)', cursor: 'pointer' }}>
                  <span style={{ fontSize: 12, fontWeight: 600 }}>{item.label}</span>
                  <span style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: item.active ? 'var(--color-accent)' : 'var(--color-muted)', textTransform: 'uppercase' }}>{item.active ? 'On' : 'Off'}</span>
                </button>
              ))}
            </div>
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 12 }}>
          {opsCards.map(card => (
            <div key={card.label} className="metric-card soft-glow" style={{ ['--tone' as any]: card.tone }}>
              <div className="metric-label">{card.label.toUpperCase()}</div>
              <div className="metric-value" style={{ color: card.tone }}>{card.value}</div>
              <div className="metric-sub">{card.detail}</div>
            </div>
          ))}
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1.4fr 0.8fr', gap: 16 }}>
          <div className="glass-panel" style={{ borderRadius: 22, padding: 18 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
              <div>
                <div style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--color-muted)', letterSpacing: '0.12em' }}>ATTENDANCE TREND</div>
                <div style={{ fontSize: 18, fontWeight: 700, letterSpacing: '-0.04em' }}>Session flow</div>
              </div>
              <span style={{ fontSize: 12, fontFamily: 'var(--font-mono)', color: 'var(--color-accent)' }}>{attendancePct}% today</span>
            </div>
            <AttendanceTrendChart values={trendSeries} />
          </div>

          <div className="glass-panel" style={{ borderRadius: 22, padding: 18, display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--color-muted)', letterSpacing: '0.12em' }}>QUICK INSIGHTS</div>
            <div className="mini-stat-box">
              <span className="mini-stat-label">Check-in velocity</span>
              <strong>{liveVelocity}%</strong>
            </div>
            <div className="mini-stat-box">
              <span className="mini-stat-label">Avg. delay</span>
              <strong>{avgCheckinMinutes}m</strong>
            </div>
            <div className="mini-stat-box">
              <span className="mini-stat-label">Students left</span>
              <strong>{absent}</strong>
            </div>
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 12 }}>
          {[
            { label: 'Present', value: present, color: 'var(--color-accent)', sub: 'on time' },
            { label: 'Late', value: late, color: 'var(--color-amber)', sub: 'after start' },
            { label: 'Absent', value: absent, color: 'var(--color-red)', sub: 'not scanned' },
            { label: 'Attendance', value: `${attendancePct}%`, color: 'var(--color-purple)', sub: `${total} / ${session.totalEnrolled}` },
          ].map(({ label, value, color, sub }) => (
            <div key={label} className="metric-card" style={{ ['--tone' as any]: color }}>
              <div className="metric-label">{label.toUpperCase()}</div>
              <div className="metric-value" style={{ color }}>{value}</div>
              <div className="metric-sub">{sub}</div>
            </div>
          ))}
        </div>

        <div className="command-grid" style={{ display: 'grid', gridTemplateColumns: '1.1fr 0.9fr', gap: 16 }}>
          <div className="glass-panel" style={{ borderRadius: 22, padding: 18 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <div>
                <div style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--color-muted)', letterSpacing: '0.12em' }}>AI INSIGHTS</div>
                <div style={{ fontSize: 18, fontWeight: 700, letterSpacing: '-0.04em' }}>Recommended actions</div>
              </div>
              <span className="status-badge active">Score 92</span>
            </div>
            <div className="ai-panel">
              {aiRecommendations.map(item => (
                <div key={item.title} className="ai-item">
                  <span className="insight-dot" style={{ background: item.tone }} />
                  <div>
                    <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--color-text)' }}>{item.title}</div>
                    <div style={{ fontSize: 11, color: 'var(--color-muted)', fontFamily: 'var(--font-mono)' }}>{item.detail}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="glass-panel" style={{ borderRadius: 22, padding: 18 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <div>
                <div style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--color-muted)', letterSpacing: '0.12em' }}>ENGAGEMENT</div>
                <div style={{ fontSize: 18, fontWeight: 700, letterSpacing: '-0.04em' }}>Top contributors</div>
              </div>
              <span className="status-badge neutral">Live</span>
            </div>
            <div className="leaderboard">
              {engagementLeaders.map((student, index) => (
                <div key={student.name} className="leader-row">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <div className="rank-pill">#{index + 1}</div>
                    <div>
                      <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--color-text)' }}>{student.name}</div>
                      <div style={{ fontSize: 11, color: 'var(--color-muted)', fontFamily: 'var(--font-mono)' }}>{student.delta}</div>
                    </div>
                  </div>
                  <strong style={{ fontSize: 18, letterSpacing: '-0.04em', color: 'var(--color-accent)' }}>{student.score}</strong>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '0.9fr 1.1fr', gap: 16 }}>
          <div className="glass-panel" style={{ borderRadius: 22, padding: 18 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <div>
                <div style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--color-muted)', letterSpacing: '0.12em' }}>SMART AUTOMATION</div>
                <div style={{ fontSize: 18, fontWeight: 700, letterSpacing: '-0.04em' }}>Operations ready</div>
              </div>
              <span className="status-badge active">Online</span>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10 }}>
              {automationCards.map(card => (
                <div key={card.label} style={{ padding: 14, borderRadius: 14, background: theme === 'light' ? 'linear-gradient(180deg, rgba(255,255,255,0.94), rgba(240,245,255,0.92))' : 'linear-gradient(180deg, rgba(17,24,39,0.82), rgba(10,14,23,0.72))', border: '1px solid var(--color-border)' }}>
                  <div style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--color-muted)', letterSpacing: '0.08em', marginBottom: 12 }}>{card.label.toUpperCase()}</div>
                  <div style={{ fontSize: 24, fontWeight: 700, letterSpacing: '-0.05em', color: card.tone, marginBottom: 4 }}>{card.value}</div>
                  <div style={{ fontSize: 11, color: 'var(--color-subtle)', fontFamily: 'var(--font-mono)' }}>{card.detail}</div>
                </div>
              ))}
            </div>
          </div>

          <div className="glass-panel" style={{ borderRadius: 22, padding: 18 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <div>
                <div style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--color-muted)', letterSpacing: '0.12em' }}>CLASS AGENDA</div>
                <div style={{ fontSize: 18, fontWeight: 700, letterSpacing: '-0.04em' }}>Today’s flow</div>
              </div>
              <span className="status-badge neutral">4 items</span>
            </div>
            <div style={{ display: 'grid', gap: 10 }}>
              {classAgenda.map(slot => (
                <div key={slot.time} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: '10px 12px', borderRadius: 12, background: theme === 'light' ? 'linear-gradient(180deg, rgba(255,255,255,0.96), rgba(240,245,255,0.92))' : 'linear-gradient(180deg, rgba(17,24,39,0.8), rgba(10,14,23,0.72))', border: '1px solid var(--color-border)' }}>
                  <div>
                    <div style={{ fontSize: 11, fontFamily: 'var(--font-mono)', color: 'var(--color-accent)' }}>{slot.time}</div>
                    <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--color-text)' }}>{slot.label}</div>
                  </div>
                  <span style={{ fontSize: 10, fontFamily: 'var(--font-mono)', padding: '4px 7px', borderRadius: 999, background: theme === 'light' ? 'rgba(17,24,39,0.04)' : 'rgba(148,163,184,0.06)', border: '1px solid var(--color-border)', color: 'var(--color-subtle)' }}>{slot.status}</span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {!instructorName && <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
          <div className="glass-panel" style={{ borderRadius: 22, padding: 18 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <div>
                <div style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--color-muted)', letterSpacing: '0.12em' }}>CAMPUS PULSE</div>
                <div style={{ fontSize: 18, fontWeight: 700, letterSpacing: '-0.04em' }}>Live facility health</div>
              </div>
              <span className="status-badge active">Stable</span>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10 }}>
              {campusPulse.map(item => (
                <div key={item.label} style={{ borderRadius: 14, padding: 14, border: '1px solid var(--color-border)', background: theme === 'light' ? 'linear-gradient(180deg, rgba(255,255,255,0.96), rgba(240,245,255,0.92))' : 'linear-gradient(180deg, rgba(17,24,39,0.8), rgba(10,14,23,0.72))' }}>
                  <div style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--color-muted)', letterSpacing: '0.08em', marginBottom: 8 }}>{item.label.toUpperCase()}</div>
                  <div style={{ fontSize: 24, fontWeight: 700, letterSpacing: '-0.05em', color: item.tone }}>{item.value}</div>
                </div>
              ))}
            </div>
          </div>

          <div className="glass-panel" style={{ borderRadius: 22, padding: 18 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <div>
                <div style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--color-muted)', letterSpacing: '0.12em' }}>FACULTY FEED</div>
                <div style={{ fontSize: 18, fontWeight: 700, letterSpacing: '-0.04em' }}>Team activity</div>
              </div>
              <span className="status-badge neutral">3 updates</span>
            </div>
            <div style={{ display: 'grid', gap: 10 }}>
              {facultyStream.map(person => (
                <div key={person.name} style={{ padding: '11px 12px', borderRadius: 12, border: '1px solid var(--color-border)', background: theme === 'light' ? 'linear-gradient(180deg, rgba(255,255,255,0.96), rgba(240,245,255,0.92))' : 'linear-gradient(180deg, rgba(17,24,39,0.8), rgba(10,14,23,0.72))' }}>
                  <div style={{ fontWeight: 600, color: 'var(--color-text)', marginBottom: 4 }}>{person.name}</div>
                  <div style={{ fontSize: 11, color: 'var(--color-muted)', fontFamily: 'var(--font-mono)' }}>{person.note}</div>
                </div>
              ))}
            </div>
          </div>
        </div>}

        {!instructorName && <div style={{ display: 'grid', gridTemplateColumns: '1.1fr 0.9fr', gap: 16 }}>
          <div className="glass-panel" style={{ borderRadius: 22, padding: 18 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <div>
                <div style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--color-muted)', letterSpacing: '0.12em' }}>STRATEGY TRACKER</div>
                <div style={{ fontSize: 18, fontWeight: 700, letterSpacing: '-0.04em' }}>Quarter goals</div>
              </div>
              <span className="status-badge neutral">Updated</span>
            </div>
            <div style={{ display: 'grid', gap: 12 }}>
              {roadmap.map(item => (
                <div key={item.label} style={{ padding: 12, borderRadius: 12, border: '1px solid var(--color-border)', background: theme === 'light' ? 'linear-gradient(180deg, rgba(255,255,255,0.96), rgba(240,245,255,0.92))' : 'linear-gradient(180deg, rgba(17,24,39,0.8), rgba(10,14,23,0.72))' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
                    <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--color-text)' }}>{item.label}</span>
                    <span style={{ fontSize: 11, fontFamily: 'var(--font-mono)', color: 'var(--color-accent)' }}>{item.progress}%</span>
                  </div>
                  <div style={{ height: 8, borderRadius: 999, background: theme === 'light' ? 'rgba(17,24,39,0.08)' : 'rgba(148,163,184,0.12)', overflow: 'hidden' }}>
                    <div style={{ height: '100%', width: `${item.progress}%`, borderRadius: 999, background: 'linear-gradient(90deg, var(--color-accent), var(--color-purple))' }} />
                  </div>
                  <div style={{ fontSize: 11, color: 'var(--color-muted)', fontFamily: 'var(--font-mono)', marginTop: 8 }}>{item.note}</div>
                </div>
              ))}
            </div>
          </div>

          <div className="glass-panel" style={{ borderRadius: 22, padding: 18 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <div>
                <div style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--color-muted)', letterSpacing: '0.12em' }}>INSIGHT</div>
                <div style={{ fontSize: 18, fontWeight: 700, letterSpacing: '-0.04em' }}>Priority note</div>
              </div>
              <span className="status-badge active">Focus</span>
            </div>
            <div style={{ padding: 14, borderRadius: 14, background: 'linear-gradient(135deg, rgba(0,232,122,0.12), rgba(139,92,246,0.08))', border: '1px solid rgba(0,232,122,0.22)' }}>
              <div style={{ fontSize: 13, color: 'var(--color-text)', lineHeight: 1.8 }}>
                Attendance quality is trending above target. Maintain QR refresh pacing and send a reminder to the remaining late check-ins before the next class segment.
              </div>
            </div>
          </div>
        </div>}

        <div className="command-grid" style={{ display: 'grid', gridTemplateColumns: instructorName ? '1fr' : '1.2fr 0.8fr', gap: 16 }}>
          {!instructorName && (
          <div className="glass-panel" style={{ borderRadius: 22, padding: 18 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 18 }}>
              <div>
                <div style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--color-muted)', letterSpacing: '0.12em' }}>OPS OVERVIEW</div>
                <div style={{ fontSize: 18, fontWeight: 700, letterSpacing: '-0.04em' }}>Command center</div>
              </div>
              <span className="status-badge active" style={{ padding: '6px 10px' }}>LIVE</span>
            </div>
            <div className="operations-grid">
              <div className="ops-card">
                <span className="ops-card-label">On-time rate</span>
                <strong>{onTimeRate}%</strong>
                <div className="strength-bar"><span style={{ width: `${onTimeRate}%`, background: 'linear-gradient(90deg, var(--color-accent), var(--color-purple))' }} /></div>
              </div>
              <div className="ops-card">
                <span className="ops-card-label">Risk index</span>
                <strong>{Math.round(riskIndex)}%</strong>
                <div className="strength-bar"><span style={{ width: `${Math.round(riskIndex)}%`, background: 'linear-gradient(90deg, var(--color-amber), var(--color-red))' }} /></div>
              </div>
              <div className="ops-card accent">
                <span className="ops-card-label">Queue depth</span>
                <strong>{late + absent}</strong>
                <div className="ops-side-note">{late ? `${late} delayed` : 'No delays'} · {absent} pending</div>
              </div>
            </div>
          </div>
          )}

          <div className="glass-panel" style={{ borderRadius: 22, padding: 18 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <div>
                <div style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--color-muted)', letterSpacing: '0.12em' }}>LIVE FEED</div>
                <div style={{ fontSize: 18, fontWeight: 700, letterSpacing: '-0.04em' }}>Recent activity</div>
              </div>
              <span style={{ fontSize: 12, fontFamily: 'var(--font-mono)', color: 'var(--color-accent)' }}>{attendees.length} events</span>
            </div>
            <div className="feed-list">
              {attendees.slice(0, 5).map((person, index) => (
                <div key={person.id} className="feed-item">
                  <span className="pulse-dot" style={{ background: person.status === 'present' ? 'var(--color-accent)' : 'var(--color-amber)' }} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--color-text)' }}>{person.name}</div>
                    <div style={{ fontSize: 11, color: 'var(--color-muted)', fontFamily: 'var(--font-mono)' }}>{person.studentId}</div>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <div style={{ fontSize: 11, color: 'var(--color-subtle)', fontFamily: 'var(--font-mono)' }}>{fmtShort(person.checkInTime)}</div>
                    <div style={{ fontSize: 10, color: person.status === 'present' ? 'var(--color-accent)' : 'var(--color-amber)', fontFamily: 'var(--font-mono)', textTransform: 'uppercase' }}>{person.status}</div>
                  </div>
                  {index < 4 && <div className="feed-divider" />}
                </div>
              ))}
            </div>
          </div>
        </div>

      </main>
    </div>
  )
}

const AUTH_MAX_ATTEMPTS = 5
const AUTH_LOCKOUT_MS = 15 * 60 * 1000

function normalizeUsername(value: string) {
  return value.trim().toLowerCase()
}

function validatePassword(password: string) {
  if (password.length < 10) return 'Password must be at least 10 characters.'
  if (!/[A-Z]/.test(password) || !/[a-z]/.test(password) || !/[0-9]/.test(password) || !/[^A-Za-z0-9]/.test(password)) {
    return 'Use uppercase, lowercase, a number, and a special character.'
  }
  return ''
}

function isValidEmail(email: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
}

function createOtp() {
  if (typeof crypto !== 'undefined' && 'getRandomValues' in crypto) {
    const values = new Uint32Array(1)
    crypto.getRandomValues(values)
    return String(values[0] % 1000000).padStart(6, '0')
  }
  return String(Math.floor(Math.random() * 1000000)).padStart(6, '0')
}

const authFailures = new Map<string, { attempts: number; lockedUntil: number }>()
function LoginScreen({
  theme,
  role,
  setRole,
  username,
  setUsername,
  password,
  setPassword,
  error,
  isLoading,
  onLogin,
  otpRequired,
  otpKind,
  otpCode,
  otpHint,
  onVerifyOtp,
  onResendOtp,
  onRegister,
}: {
  theme: 'dark' | 'light'
  role: Role
  setRole: (r: Role) => void
  username: string
  setUsername: (v: string) => void
  password: string
  setPassword: (v: string) => void
  error: string
  isLoading: boolean
  onLogin: () => void
  otpRequired: boolean
  otpKind: 'signin' | 'register' | null
  otpCode: string
  otpHint: string
  onVerifyOtp: (code: string) => void
  onResendOtp: () => void
  onRegister: (name: string, email: string, studentId: string, department: string, batch: string, designation: string, confirmPassword: string, muIdCardUrl?: string, userId?: string) => void
}) {
  const [mode, setMode] = useState<'signin' | 'register'>('signin')
  const [name, setName] = useState(() => {
    try { return JSON.parse(localStorage.getItem('qr-registration-draft') || '{}').name || '' } catch { return '' }
  })
  const [email, setEmail] = useState(() => {
    try { return JSON.parse(localStorage.getItem('qr-registration-draft') || '{}').email || '' } catch { return '' }
  })
  const [studentId, setStudentId] = useState(() => {
    try { return JSON.parse(localStorage.getItem('qr-registration-draft') || '{}').studentId || '' } catch { return '' }
  })
  const [department, setDepartment] = useState('')
  const [staffUserId, setStaffUserId] = useState('')
  const [staffIdCardUrl, setStaffIdCardUrl] = useState('')
  const [teacherPhotoUrl, setTeacherPhotoUrl] = useState('')
  const [batch, setBatch] = useState('')
  const [designation, setDesignation] = useState('')
  const [muIdCardUrl, setMuIdCardUrl] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [otp, setOtp] = useState('')
  const [submitPhase, setSubmitPhase] = useState<'idle' | 'processing' | 'success'>('idle')
  const cards: { role: Role; label: string; description: string }[] = [
    { role: 'authority', label: 'Authority', description: 'Manage system access' },
    { role: 'deptHead', label: 'Head of Department', description: 'Review department teacher requests' },
    { role: 'teacher', label: 'Teacher', description: 'Full class operations' },
    { role: 'student', label: 'Student', description: 'Own attendance only' },
  ]

  const roleLabel = role === 'deptHead' ? 'Head of Department' : role.charAt(0).toUpperCase() + role.slice(1)
  const roleButtonTheme = {
    teacher: { start: '#059669', end: '#34d399', icon: 'M12 3 4 7v5c0 4.5 3.4 7.8 8 9 4.6-1.2 8-4.5 8-9V7l-8-4Z' },
    student: { start: '#0891b2', end: '#22d3ee', icon: 'M4 5.5 12 3l8 2.5v6L12 14l-8-2.5v-6ZM7 14v3l5 2 5-2v-3' },
    authority: { start: '#7c3aed', end: '#fbbf24', icon: 'M12 3 4 7v5c0 4.5 3.4 7.8 8 9 4.6-1.2 8-4.5 8-9V7l-8-4Zm0 5v7m-3.5-3.5h7' },
    deptHead: { start: '#0891b2', end: '#34d399', icon: 'M3 21h18M5 21V7l7-4 7 4v14M9 10h1m4 0h1m-6 4h1m4 0h1m-5 7v-4h4v4' },
  }[role]

  const readImage = (file: File, setter: (value: string) => void) => {
    if (!file.type.startsWith('image/')) return
    if (file.size > 3 * 1024 * 1024) return
    const reader = new FileReader()
    reader.onload = () => setter(typeof reader.result === 'string' ? reader.result : '')
    reader.readAsDataURL(file)
  }

  const readStaffIdImage = (file: File, setter: (value: string) => void) => {
    setLoginError('')
    if (!['image/jpeg', 'image/png'].includes(file.type)) {
      setLoginError('Only JPEG or PNG photos of the physical Metropolitan University teacher ID card are allowed.')
      return
    }
    if (file.size > 3 * 1024 * 1024) {
      setLoginError('The ID card image must be smaller than 3 MB.')
      return
    }
    const objectUrl = URL.createObjectURL(file)
    const image = new Image()
    image.onload = () => {
      URL.revokeObjectURL(objectUrl)
      const ratio = image.naturalWidth / image.naturalHeight
      if (ratio < 0.55 || ratio > 0.75 || image.naturalWidth < 240 || image.naturalHeight < 360) {
        setLoginError('Upload a clear portrait photo of the Metropolitan University physical teacher ID card.')
        setter('')
        return
      }
      const reader = new FileReader()
      reader.onload = () => setter(typeof reader.result === 'string' ? reader.result : '')
      reader.readAsDataURL(file)
    }
    image.onerror = () => {
      URL.revokeObjectURL(objectUrl)
      setLoginError('The selected file is not a valid image.')
      setter('')
    }
    image.src = objectUrl
  }

  useEffect(() => {
    try {
      const draft = JSON.parse(localStorage.getItem('qr-registration-draft') || '{}')
      if (!username && draft.username) setUsername(draft.username)
    } catch {}
  }, [])

  useEffect(() => {
    try {
      localStorage.setItem('qr-registration-draft', JSON.stringify({ name, email, studentId, department, batch, designation, username }))
    } catch {}
  }, [batch, department, designation, email, name, studentId, username])

  useEffect(() => {
    if (otpRequired && otpKind) setMode(otpKind)
  }, [otpKind, otpRequired])

  useEffect(() => {
    if (role === 'authority') setMode('signin')
  }, [role])

  useEffect(() => {
    if (otpRequired && otpKind === 'register' && otpCode) setOtp(otpCode)
  }, [otpCode, otpKind, otpRequired])

  useEffect(() => {
    if (isLoading) {
      setSubmitPhase('processing')
      return
    }
    if (submitPhase !== 'processing') return
    if (error) {
      setSubmitPhase('idle')
      return
    }
    setSubmitPhase('success')
    const timer = window.setTimeout(() => setSubmitPhase('idle'), 1200)
    return () => window.clearTimeout(timer)
  }, [error, isLoading, submitPhase])

  const lightMode = theme === 'light'

  return (
    <div className={`login-screen ${lightMode ? 'light-mode' : 'dark-mode'}`} style={{ minHeight: '100dvh', display: 'grid', placeItems: 'center', background: lightMode ? 'linear-gradient(135deg, #f5f8ff, #eaf2ff 55%, #ffffff)' : 'radial-gradient(circle at top, rgba(0,232,122,0.12), transparent 30%), linear-gradient(135deg, #07130d, #0f172a 55%, #111827)', padding: 24 }}>
      <div style={{ width: '100%', maxWidth: 440, background: lightMode ? 'rgba(255, 255, 255, 0.94)' : 'rgba(15, 23, 42, 0.82)', border: '1px solid rgba(148,163,184,0.2)', borderRadius: 20, boxShadow: lightMode ? '0 30px 80px rgba(30,64,175,0.14)' : '0 30px 80px rgba(2,6,23,0.55)', overflow: 'hidden' }}>
        <div style={{ padding: '22px 22px 14px' }}>
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4, marginBottom: 12 }}>
            <img src="/mu-logo.svg" alt="Metropolitan University logo" style={{ width: 140, height: 70, display: 'block', objectFit: 'contain' }} />
            <div className="login-campus" style={{ fontSize: 11, color: '#bac5ea' }}>Bateshwar, Sylhet-3104</div>
          </div>
          <h1 style={{ margin: 0, fontSize: 30, letterSpacing: '-0.06em', color: lightMode ? '#10213f' : '#edf3ff' }}>Attendance Portal</h1>
          <div className="login-term" style={{ marginTop: 6, color: '#8db8df', fontSize: 12, fontFamily: 'var(--font-mono)' }}>AUTUMN 2026 · CSE-323 / CSE-300</div>
          <div style={{ display: 'flex', gap: 6, marginTop: 16, padding: 4, borderRadius: 10, background: 'rgba(2,6,23,0.5)' }}>
            {(['signin', ...(role === 'authority' ? [] : ['register'])] as const).map(option => (
              <button key={option} type="button" disabled={otpRequired} onClick={() => setMode(option)} style={{ flex: 1, padding: '8px 10px', border: 'none', borderRadius: 7, cursor: otpRequired ? 'not-allowed' : 'pointer', opacity: otpRequired && mode !== option ? 0.45 : 1, background: mode === option ? 'rgba(0,232,122,0.16)' : 'transparent', color: mode === option ? '#9af7c4' : '#bac5ea', fontWeight: 700, fontSize: 12 }}>
                {option === 'signin' ? 'Sign In' : 'Register'}
              </button>
            ))}
          </div>
        </div>

        <div style={{ padding: '0 22px 10px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 10 }}>
            <span style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: '#bac5ea', letterSpacing: '0.08em' }}>ROLE</span>
            <span style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', borderRadius: 999, padding: '6px 10px', background: 'rgba(0,232,122,0.12)', border: '1px solid rgba(0,232,122,0.28)', color: '#9af7c4', fontSize: 11, fontWeight: 700 }}>
              {roleLabel}
            </span>
          </div>

          <div style={{ display: 'grid', gap: 10 }}>
            {cards.map(item => (
              <button
                key={item.role}
                type="button"
                onClick={() => setRole(item.role)}
                onMouseEnter={e => {
                  if (role !== item.role) {
                    e.currentTarget.style.background = 'rgba(15, 23, 42, 0.9)'
                    e.currentTarget.style.transform = 'translateY(-1px)'
                  }
                }}
                onMouseLeave={e => {
                  if (role !== item.role) {
                    e.currentTarget.style.background = 'rgba(15, 23, 42, 0.72)'
                    e.currentTarget.style.transform = 'translateY(0)'
                  }
                }}
                onFocus={e => {
                  e.currentTarget.style.outline = '2px solid rgba(0,232,122,0.8)'
                  e.currentTarget.style.outlineOffset = '2px'
                }}
                onBlur={e => {
                  e.currentTarget.style.outline = 'none'
                  e.currentTarget.style.outlineOffset = '0px'
                }}
                style={{
                  width: '100%',
                  textAlign: 'left',
                  padding: '12px 14px',
                  borderRadius: 12,
                  border: role === item.role ? '1px solid rgba(0,232,122,0.4)' : '1px solid rgba(148,163,184,0.18)',
                  background: role === item.role ? 'rgba(0,232,122,0.08)' : 'rgba(15, 23, 42, 0.72)',
                  color: '#edf3ff',
                  cursor: 'pointer',
                  transition: 'all 0.15s ease',
                }}
              >
                <div style={{ fontSize: 13, fontWeight: 700 }}>{item.label}</div>
                <div style={{ fontSize: 11, color: '#bac5ea', marginTop: 2 }}>{item.description}</div>
              </button>
            ))}
          </div>
        </div>

        <form key={`${role}-${mode}-${otpRequired ? otpKind : 'standard'}`} className="role-fields-enter" onSubmit={e => { e.preventDefault();         if (otpRequired) onVerifyOtp(otp); else if (mode === 'signin') onLogin(); else onRegister(name, email, studentId, department, batch, designation, confirmPassword, role === 'student' ? muIdCardUrl : role === 'teacher' ? teacherPhotoUrl : '', staffUserId) }} style={{ padding: '12px 22px 22px', display: 'grid', gap: 12 }}>
          {mode === 'register' && <>
            <label style={{ display: 'grid', gap: 6 }}>
              <span style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: '#bac5ea', letterSpacing: '0.08em' }}>FULL NAME</span>
              <input value={name} onChange={e => setName(e.target.value)} placeholder="Your full name" style={{ background: '#0b1220', border: '1px solid rgba(148,163,184,0.2)', borderRadius: 10, color: '#edf3ff', padding: '10px 12px' }} />
            </label>
            <label style={{ display: 'grid', gap: 6 }}>
              <span style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: '#bac5ea', letterSpacing: '0.08em' }}>EMAIL</span>
              <input type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder={role === 'deptHead' ? 'hod.dept.metrouni.bd1@gmail.com' : 'name@example.com'} style={{ background: '#0b1220', border: '1px solid rgba(148,163,184,0.2)', borderRadius: 10, color: '#edf3ff', padding: '10px 12px' }} />
            </label>
            {role === 'student' && <label style={{ display: 'grid', gap: 6 }}>
              <span style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: '#bac5ea', letterSpacing: '0.08em' }}>STUDENT ID</span>
              <input value={studentId} onChange={e => setStudentId(e.target.value)} placeholder="e.g. 123-456-789" pattern="[0-9]{3}-[0-9]{3}-[0-9]{3}" style={{ background: '#0b1220', border: '1px solid rgba(148,163,184,0.2)', borderRadius: 10, color: '#edf3ff', padding: '10px 12px' }} />
            </label>}
            {role === 'student' && <>
              <label style={{ display: 'grid', gap: 6 }}><span style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: '#bac5ea', letterSpacing: '0.08em' }}>DEPARTMENT</span><select required value={department} onChange={e => setDepartment(e.target.value)} style={{ background: '#0b1220', border: '1px solid rgba(148,163,184,0.2)', borderRadius: 10, color: '#edf3ff', padding: '10px 12px' }}><option value="" disabled>Select your department</option>{DEPARTMENTS.map(item => <option key={item.id} value={item.id}>{item.id} · {item.name}</option>)}</select></label>
              <label style={{ display: 'grid', gap: 6 }}><span style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: '#bac5ea', letterSpacing: '0.08em' }}>BATCH</span><input value={batch} onChange={e => setBatch(e.target.value)} placeholder="e.g. 2024" style={{ background: '#0b1220', border: '1px solid rgba(148,163,184,0.2)', borderRadius: 10, color: '#edf3ff', padding: '10px 12px' }} /></label>
              <label style={{ display: 'grid', gap: 6 }}><span style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: '#bac5ea', letterSpacing: '0.08em' }}>MU STUDENT ID CARD</span><input type="file" required accept="image/jpeg,image/png,image/webp" onChange={e => { const file = e.target.files?.[0]; setMuIdCardUrl(''); if (file) readImage(file, setMuIdCardUrl) }} style={{ color: '#edf3ff', padding: '8px 0' }} /><small style={{ color: muIdCardUrl ? '#86efac' : '#fbbf24' }}>{muIdCardUrl ? 'Card ready — the student ID will be verified against this card.' : 'Upload a clear front photo showing the printed Student ID.'}</small>{muIdCardUrl && <div style={{ borderRadius: 12, border: '1px solid rgba(134,239,172,0.28)', background: '#020617', overflow: 'hidden', height: 150 }}><img src={muIdCardUrl} alt="Uploaded MU student ID card preview" style={{ width: '100%', height: '100%', objectFit: 'contain' }} /></div>}</label>
            </>}
            {(role === 'teacher' || role === 'deptHead') && <>
              <label style={{ display: 'grid', gap: 6 }}><span style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: '#bac5ea', letterSpacing: '0.08em' }}>DEPARTMENT</span><select required value={department} onChange={e => setDepartment(e.target.value)} style={{ background: '#0b1220', border: '1px solid rgba(148,163,184,0.2)', borderRadius: 10, color: '#edf3ff', padding: '10px 12px' }}><option value="" disabled>Select your department</option>{DEPARTMENTS.map(item => <option key={item.id} value={item.id}>{item.id} · {item.name}</option>)}</select></label>
              {role === 'teacher' && <>
                <label style={{ display: 'grid', gap: 6 }}><span style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: '#bac5ea', letterSpacing: '0.08em' }}>DESIGNATION</span><input value={designation} onChange={e => setDesignation(e.target.value)} placeholder="e.g. Assistant Professor" style={{ background: '#0b1220', border: '1px solid rgba(148,163,184,0.2)', borderRadius: 10, color: '#edf3ff', padding: '10px 12px' }} /></label>
                <label style={{ display: 'grid', gap: 6 }}><span style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: '#bac5ea', letterSpacing: '0.08em' }}>TEACHER PHOTO</span><input type="file" required accept="image/jpeg,image/png,image/webp" capture="user" onChange={e => { const file = e.target.files?.[0]; setTeacherPhotoUrl(''); if (file) readImage(file, setTeacherPhotoUrl) }} style={{ color: '#edf3ff', padding: '8px 0' }} /><small style={{ color: teacherPhotoUrl ? '#86efac' : '#91a4c6' }}>{teacherPhotoUrl ? 'Photo attached for HOD approval' : 'Take a clear portrait photo or upload one for HOD approval'}</small>{teacherPhotoUrl && <img src={teacherPhotoUrl} alt="Teacher approval photo preview" style={{ width: '100%', height: 180, objectFit: 'contain', borderRadius: 12, border: '1px solid rgba(134,239,172,0.28)', background: '#020617' }} />}</label>
              </>}
            </>}
          </>}
          <label style={{ display: 'grid', gap: 6 }}>
            <span style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: '#bac5ea', letterSpacing: '0.08em' }}>{role === 'authority' ? 'AUTHORITY EMAIL' : 'USERNAME'}</span>
            <input
              value={username}
              onChange={e => setUsername(e.target.value)}
              placeholder={role === 'student' ? 'student' : role === 'teacher' ? 'teacher' : role === 'deptHead' ? 'hod.dept.metrouni.bd1@gmail.com' : 'metrouni.edu.bd1@gmail.com'}
              type={role === 'authority' ? 'email' : 'text'}
              autoComplete="username"
              style={{ background: '#0b1220', border: '1px solid rgba(148,163,184,0.2)', borderRadius: 10, color: '#edf3ff', padding: '10px 12px', transition: 'border-color 0.15s ease, box-shadow 0.15s ease', outline: 'none' }}
              onFocus={e => { e.currentTarget.style.borderColor = 'rgba(0,232,122,0.6)'; e.currentTarget.style.boxShadow = '0 0 0 2px rgba(0,232,122,0.15)' }}
              onBlur={e => { e.currentTarget.style.borderColor = 'rgba(148,163,184,0.2)'; e.currentTarget.style.boxShadow = 'none' }}
            />
          </label>

          {otpRequired && <div style={{ display: 'grid', gap: 8, padding: 12, borderRadius: 10, border: '1px solid rgba(0,232,122,0.28)', background: 'rgba(0,232,122,0.07)' }}>
            <span style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: '#9af7c4', letterSpacing: '0.08em' }}>ONE-TIME PASSCODE</span>
            <input value={otp} onChange={e => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" placeholder="6-digit code" aria-label="One-time passcode" style={{ background: '#0b1220', border: '1px solid rgba(148,163,184,0.2)', borderRadius: 10, color: '#edf3ff', padding: '10px 12px', letterSpacing: '0.25em' }} />
            <div style={{ fontSize: 11, color: '#91a4c6' }}>{otpHint}</div>
            <button type="button" onClick={onResendOtp} style={{ justifySelf: 'start', border: 'none', background: 'transparent', color: '#9af7c4', padding: 0, cursor: 'pointer', fontSize: 11 }}>Resend code</button>
          </div>}

          {mode === 'register' && <label style={{ display: 'grid', gap: 6 }}>
            <span style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: '#bac5ea', letterSpacing: '0.08em' }}>CONFIRM PASSWORD</span>
            <input type="password" value={confirmPassword} onChange={e => setConfirmPassword(e.target.value)} placeholder="Repeat password" autoComplete="new-password" style={{ background: '#0b1220', border: '1px solid rgba(148,163,184,0.2)', borderRadius: 10, color: '#edf3ff', padding: '10px 12px' }} />
          </label>}

          {role !== 'authority' && <label style={{ display: 'grid', gap: 6 }}>
            <span style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: '#bac5ea', letterSpacing: '0.08em' }}>PASSWORD</span>
            <input
              type="password"
              value={password}
              onChange={e => setPassword(e.target.value)}
              placeholder="Enter password"
              autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
              style={{ background: '#0b1220', border: '1px solid rgba(148,163,184,0.2)', borderRadius: 10, color: '#edf3ff', padding: '10px 12px', transition: 'border-color 0.15s ease, box-shadow 0.15s ease', outline: 'none' }}
              onFocus={e => { e.currentTarget.style.borderColor = 'rgba(0,232,122,0.6)'; e.currentTarget.style.boxShadow = '0 0 0 2px rgba(0,232,122,0.15)' }}
              onBlur={e => { e.currentTarget.style.borderColor = 'rgba(148,163,184,0.2)'; e.currentTarget.style.boxShadow = 'none' }}
            />
            {mode === 'register' && <div style={{ fontSize: 11, color: '#91a4c6', lineHeight: 1.5 }}>Use 10+ characters with uppercase, lowercase, a number, and a special character.</div>}
          </label>}

          {error && (
            <div style={{ fontSize: 12, color: '#fda4af', background: 'rgba(244,63,94,0.08)', border: '1px solid rgba(244,63,94,0.22)', borderRadius: 10, padding: '8px 10px' }}>
              {error}
            </div>
          )}

          <button
            type="submit"
            className={`login-submit ${submitPhase}`}
            disabled={isLoading}
            onMouseEnter={e => { if (!isLoading) { e.currentTarget.style.filter = 'brightness(0.96)'; e.currentTarget.style.transform = 'translateY(-1px)' } }}
            onMouseLeave={e => { e.currentTarget.style.filter = 'none'; e.currentTarget.style.transform = 'translateY(0)' }}
            onFocus={e => { e.currentTarget.style.outline = '2px solid rgba(0,232,122,0.85)'; e.currentTarget.style.outlineOffset = '2px' }}
            onBlur={e => { e.currentTarget.style.outline = 'none'; e.currentTarget.style.outlineOffset = '0px' }}
            style={{
              width: '100%',
              padding: '12px 14px',
              borderRadius: 10,
              border: 'none',
              cursor: isLoading ? 'not-allowed' : 'pointer',
              background: submitPhase === 'success' ? 'linear-gradient(135deg, #16a34a, #34d399)' : `linear-gradient(135deg, ${roleButtonTheme.start}, ${roleButtonTheme.end})`,
              color: isLoading ? '#dfe8ff' : '#07130d',
              fontWeight: 700,
              fontSize: 14,
              opacity: isLoading ? 0.85 : 1,
              transition: 'all 0.15s ease',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 8,
              boxShadow: `0 14px 30px ${roleButtonTheme.start}55`,
            }}
          >
            {submitPhase === 'processing' ? (
              <>
                <span style={{ width: 14, height: 14, borderRadius: '50%', border: '2px solid rgba(255,255,255,0.5)', borderTopColor: '#ffffff', display: 'inline-block', animation: 'spin 0.7s linear infinite' }} />
                <span>Processing securely...</span>
              </>
            ) : submitPhase === 'success' ? (
              <>
                <svg className="login-success-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3"><path d="m5 12 4 4L19 6" /></svg>
                <span>Verified successfully</span>
              </>
            ) : (
              <>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d={roleButtonTheme.icon} strokeLinecap="round" strokeLinejoin="round" /></svg>
                <span>{otpRequired ? (otpKind === 'register' ? 'Verify Registration Code' : 'Verify Sign-In Code') : mode === 'signin' ? `Sign In as ${roleLabel}` : `Register as ${roleLabel}`}</span>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" style={{ opacity: 0.7 }}><path d="M5 12h14m-6-6 6 6-6 6" strokeLinecap="round" strokeLinejoin="round" /></svg>
              </>
            )}
          </button>
        </form>
        <div style={{ padding: '0 22px 18px', textAlign: 'center', fontSize: 11, color: lightMode ? '#52627a' : '#bac5ea' }}>
          Developed by <strong style={{ color: lightMode ? '#003366' : '#dfe8ff' }}>Mahdi Islam Chowdhury</strong>
          <div style={{ display: 'flex', justifyContent: 'center', gap: 12, marginTop: 7, flexWrap: 'wrap' }}>
            <a href="https://www.instagram.com/mahdixoneshot?stkn=MWhsc291MGJkbXh0cw%3D%3D&utm_source=qr" target="_blank" rel="noreferrer" style={{ color: lightMode ? '#174a7e' : '#9af7c4' }}>Instagram</a>
            <a href="https://www.facebook.com/share/1PWBMP3egL/?mibextid=wwXIfr" target="_blank" rel="noreferrer" style={{ color: lightMode ? '#174a7e' : '#9af7c4' }}>Facebook</a>
            <a href="mailto:mahdiislam456@gmail.com" style={{ color: lightMode ? '#174a7e' : '#9af7c4' }}>Email</a>
          </div>
        </div>
      </div>
    </div>
  )
}

function UnauthorizedScreen({ onBack }: { onBack: () => void }) {
  return (
    <div style={{ minHeight: '100dvh', display: 'grid', placeItems: 'center', padding: 24, background: '#070b14', color: '#edf3ff' }}>
      <div style={{ maxWidth: 420, textAlign: 'center', padding: 28, borderRadius: 18, border: '1px solid rgba(244,63,94,0.3)', background: 'rgba(15,23,42,0.86)' }}>
        <div style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: '#f43f5e', letterSpacing: '0.12em' }}>ACCESS DENIED</div>
        <h1 style={{ margin: '10px 0 8px', fontSize: 26 }}>Unauthorized route</h1>
        <p style={{ margin: '0 0 18px', color: '#bac5ea', lineHeight: 1.6 }}>Your role does not have permission to open this section.</p>
        <button type="button" className="action-button primary" onClick={onBack}>Return to my dashboard</button>
      </div>
    </div>
  )
}

function TeacherApprovalPanel({ theme, accounts, onApprove }: { theme: 'dark' | 'light'; accounts: RegisteredAccount[]; onApprove: (username: string, secret: string) => boolean }) {
  const [secret, setSecret] = useState('')
  const [message, setMessage] = useState('')
  const pendingTeachers = accounts.filter(account => account.role === 'teacher' && account.isApproved !== true)
  const panelBackground = theme === 'light' ? '#ffffff' : 'rgba(15,23,42,0.82)'
  const textColor = theme === 'light' ? '#111827' : '#edf3ff'
  const mutedColor = theme === 'light' ? '#5d6b85' : '#bac5ea'

  return (
    <div style={{ minHeight: '100dvh', padding: 28, background: theme === 'light' ? '#f5f8ff' : '#070b14', color: textColor }}>
      <div style={{ maxWidth: 900, margin: '0 auto' }}>
        <div style={{ marginBottom: 24 }}>
          <div style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--color-accent)', letterSpacing: '0.12em' }}>AUTHORITY ACCESS</div>
          <h1 style={{ margin: '8px 0 6px', fontSize: 30 }}>Teacher approvals</h1>
          <p style={{ margin: 0, color: mutedColor }}>Review teacher identity details and approve access with the department secret.</p>
        </div>
        <div style={{ display: 'grid', gap: 14 }}>
          {!pendingTeachers.length && <div style={{ padding: 22, borderRadius: 14, background: panelBackground, border: '1px solid var(--color-border)', color: mutedColor }}>No pending teacher registrations.</div>}
          {pendingTeachers.map(account => (
            <div key={account.username} style={{ padding: 18, borderRadius: 14, background: panelBackground, border: '1px solid var(--color-border)', display: 'grid', gap: 12 }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 12 }}>
                <div><div style={{ fontSize: 10, color: mutedColor }}>NAME</div><strong>{account.displayName}</strong></div>
                <div><div style={{ fontSize: 10, color: mutedColor }}>USERNAME</div><strong>{account.username}</strong></div>
                <div><div style={{ fontSize: 10, color: mutedColor }}>EMAIL</div><strong>{account.email}</strong></div>
                <div><div style={{ fontSize: 10, color: mutedColor }}>DEPARTMENT</div><strong>{account.department || 'Not provided'}</strong></div>
                <div><div style={{ fontSize: 10, color: mutedColor }}>DESIGNATION</div><strong>{account.designation || 'Not provided'}</strong></div>
              </div>
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
                <input type="password" value={secret} onChange={event => setSecret(event.target.value)} placeholder="Department approval secret" style={{ flex: '1 1 260px', minWidth: 220, background: theme === 'light' ? '#ffffff' : '#0b1220', border: '1px solid var(--color-border)', borderRadius: 9, color: textColor, padding: '10px 12px' }} />
                <button type="button" className="action-button primary" onClick={() => setMessage(onApprove(account.username, secret) ? 'Teacher approved successfully.' : 'Invalid department secret.')}>Approve teacher</button>
              </div>
              {message && <div style={{ color: message.includes('successfully') ? 'var(--color-accent)' : '#fda4af', fontSize: 12 }}>{message}</div>}
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

function AuthorityOperationsOverview({ users, theme }: { users: ManagedUser[]; theme: 'dark' | 'light' }) {
  const roles: { id: ManagedUser['role']; label: string }[] = [
    { id: 'student', label: 'Students' },
    { id: 'teacher', label: 'Teachers' },
    { id: 'deptHead', label: 'Heads of Department' },
  ]
  const workflows = roles.map(role => {
    const records = users.filter(user => user.role === role.id)
    const verified = records.filter(user => user.isVerified).length
    const active = records.filter(user => user.role !== 'teacher' || user.isApproved).length
    const awaitingApproval = role.id === 'teacher' ? records.length - active : 0
    return { ...role, registered: records.length, verified, active, awaitingApproval, needsVerification: records.length - verified }
  })
  const total = users.length
  const verifiedTotal = users.filter(user => user.isVerified).length
  const activeTotal = workflows.reduce((sum, workflow) => sum + workflow.active, 0)
  const verificationPercent = total ? Math.round(verifiedTotal / total * 100) : 0
  const maxRoleCount = Math.max(1, ...workflows.map(workflow => workflow.registered))
  const recentUsers = [...users]
    .sort((left, right) => new Date(right.createdAt || 0).getTime() - new Date(left.createdAt || 0).getTime())
    .slice(0, 4)
  const studentFlow = workflows.find(workflow => workflow.id === 'student')!
  const staffFlow = workflows.filter(workflow => workflow.id !== 'student')
  const staffTotal = staffFlow.reduce((sum, workflow) => sum + workflow.registered, 0)
  const staffVerified = staffFlow.reduce((sum, workflow) => sum + workflow.verified, 0)
  const textColor = theme === 'light' ? '#111827' : '#edf3ff'
  const mutedColor = theme === 'light' ? '#5d6b85' : '#bac5ea'
  const panelBackground = theme === 'light' ? '#ffffff' : 'rgba(15,23,42,0.82)'
  const panelStyle = { border: '1px solid var(--color-border)', borderRadius: 8, background: panelBackground, padding: 16 }

  return (
    <div style={{ display: 'grid', gap: 12, margin: '18px 0' }}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 12 }}>
        <section style={panelStyle}>
          <div style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--color-accent)', letterSpacing: '0.12em' }}>EXECUTIVE VIEW</div>
          <h2 style={{ margin: '7px 0 14px', fontSize: 18 }}>System overview</h2>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8 }}>
            {[
              { label: 'Managed accounts', value: total },
              { label: 'Active portal access', value: activeTotal },
              { label: 'Verified identities', value: `${verifiedTotal} / ${total}` },
              { label: 'Needs verification', value: total - verifiedTotal },
            ].map(metric => <div key={metric.label} style={{ padding: 12, border: '1px solid var(--color-border)', borderRadius: 6 }}>
              <div style={{ fontSize: 10, color: mutedColor }}>{metric.label}</div>
              <strong style={{ display: 'block', marginTop: 5, fontSize: 20 }}>{metric.value}</strong>
            </div>)}
          </div>
        </section>

        <section style={panelStyle}>
          <div style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--color-accent)', letterSpacing: '0.12em' }}>SYSTEM PULSE</div>
          <h2 style={{ margin: '7px 0 12px', fontSize: 18 }}>Role workflows</h2>
          <div style={{ display: 'grid', gap: 13 }}>
            {workflows.map(workflow => (
              <div key={workflow.id}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, marginBottom: 6, fontSize: 12 }}>
                  <strong>{workflow.label}</strong><span style={{ color: mutedColor }}>{workflow.registered} total · {workflow.awaitingApproval} awaiting approval</span>
                </div>
                <div aria-label={`${workflow.label} registration and verification workflow`} style={{ display: 'grid', gap: 4 }}>
                  {[
                    { label: 'Registered', value: workflow.registered, color: 'var(--color-purple)' },
                    { label: 'Identity verified', value: workflow.verified, color: 'var(--color-accent)' },
                    { label: 'Portal access', value: workflow.active, color: 'var(--color-amber)' },
                  ].map(stage => <div key={stage.label} style={{ display: 'grid', gridTemplateColumns: '100px minmax(0, 1fr) 28px', alignItems: 'center', gap: 8, fontSize: 10, color: mutedColor }}>
                    <span>{stage.label}</span>
                    <div style={{ height: 7, background: 'var(--color-border)', borderRadius: 99, overflow: 'hidden' }}>
                      <div style={{ width: `${stage.value / maxRoleCount * 100}%`, height: '100%', background: stage.color }} />
                    </div>
                    <strong style={{ textAlign: 'right', color: textColor }}>{stage.value}</strong>
                  </div>)}
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 12 }}>
        <section style={panelStyle}>
          <div style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--color-accent)', letterSpacing: '0.12em' }}>SYSTEM OPERATIONS</div>
          <h2 style={{ margin: '7px 0 4px', fontSize: 18 }}>Command center</h2>
          <div style={{ marginBottom: 12, color: mutedColor, fontSize: 12 }}>Live facility health</div>
          <div style={{ display: 'grid', gap: 8 }}>
            {[
              ['Account service', 'Online'],
              ['Managed roles', `${roles.filter(role => workflows.find(workflow => workflow.id === role.id)?.registered).length} / ${roles.length}`],
              ['Teachers awaiting HOD', String(workflows.find(workflow => workflow.id === 'teacher')?.awaitingApproval || 0)],
              ['Student identity checks', String(studentFlow.needsVerification)],
            ].map(([label, value]) => <div key={label} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, borderBottom: '1px solid var(--color-border)', padding: '7px 0', fontSize: 12 }}>
              <span style={{ color: mutedColor }}>{label}</span><strong>{value}</strong>
            </div>)}
          </div>
        </section>

        <section style={panelStyle}>
          <div style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--color-accent)', letterSpacing: '0.12em' }}>TEAM ACTIVITY</div>
          <h2 style={{ margin: '7px 0 12px', fontSize: 18 }}>Recent registrations</h2>
          {recentUsers.length ? <div style={{ display: 'grid', gap: 8 }}>
            {recentUsers.map(user => <div key={user.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '9px 0', borderBottom: '1px solid var(--color-border)', fontSize: 12 }}>
              <div><strong>{user.name}</strong><div style={{ color: mutedColor, marginTop: 3 }}>{user.role === 'deptHead' ? 'Head of Department' : user.role} · {user.department || 'No department'}</div></div>
              <span style={{ color: mutedColor, whiteSpace: 'nowrap' }}>{user.createdAt ? new Date(user.createdAt).toLocaleDateString() : 'Recent'}</span>
            </div>)}
          </div> : <div style={{ color: mutedColor, fontSize: 12 }}>No registrations yet.</div>}
        </section>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 12 }}>
        <section style={panelStyle}>
          <div style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--color-accent)', letterSpacing: '0.12em' }}>QUARTER GOALS</div>
          <h2 style={{ margin: '7px 0 12px', fontSize: 18 }}>Verification progress</h2>
          {[
            { label: 'Student profile verification', done: studentFlow.verified, total: studentFlow.registered },
            { label: 'Staff identity verification', done: staffVerified, total: staffTotal },
            { label: 'Role coverage', done: workflows.filter(workflow => workflow.registered > 0).length, total: roles.length },
          ].map(goal => {
            const percent = goal.total ? Math.round(goal.done / goal.total * 100) : 0
            return <div key={goal.label} style={{ marginBottom: 12 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, marginBottom: 5, fontSize: 12 }}><span>{goal.label}</span><strong>{goal.done}/{goal.total} · {percent}%</strong></div>
              <div style={{ height: 7, background: 'var(--color-border)', borderRadius: 99, overflow: 'hidden' }}><div style={{ height: '100%', width: `${percent}%`, background: 'var(--color-accent)' }} /></div>
            </div>
          })}
        </section>

        <section style={{ ...panelStyle, borderColor: 'rgba(217,119,6,0.32)' }}>
          <div style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--color-amber)', letterSpacing: '0.12em' }}>PRIORITY NOTE</div>
          <h2 style={{ margin: '7px 0 12px', fontSize: 18 }}>Next action</h2>
          <p style={{ margin: 0, color: mutedColor, lineHeight: 1.6, fontSize: 13 }}>
            {(workflows.find(workflow => workflow.id === 'teacher')?.awaitingApproval || 0) > 0
              ? `${workflows.find(workflow => workflow.id === 'teacher')?.awaitingApproval} verified teacher registration(s) are waiting for HOD approval.`
              : total - verifiedTotal > 0
              ? `${total - verifiedTotal} account${total - verifiedTotal === 1 ? '' : 's'} still need identity verification. Review those profiles in the account list.`
              : 'Current identities are verified. Teacher accounts wait for HOD approval; student and HOD access follows profile verification.'}
          </p>
          <div style={{ marginTop: 12, color: 'var(--color-accent)', fontSize: 12 }}>Identity coverage · {verificationPercent}%</div>
        </section>
      </div>
    </div>
  )
}

function TeacherStudentsPanel({ theme, token }: { theme: 'dark' | 'light'; token: string }) {
  const [students, setStudents] = useState<ManagedUser[]>([])
  const [search, setSearch] = useState('')
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState('')
  const textColor = theme === 'light' ? '#111827' : '#edf3ff'
  const mutedColor = theme === 'light' ? '#5d6b85' : '#bac5ea'
  const panelBackground = theme === 'light' ? '#ffffff' : 'rgba(15,23,42,0.82)'

  useEffect(() => {
    let active = true
    setIsLoading(true)
    fetchTeacherStudents(token)
      .then(result => { if (active) setStudents(result.students) })
      .catch(requestError => { if (active) setError(requestError?.message || 'Unable to load registered students.') })
      .finally(() => { if (active) setIsLoading(false) })
    return () => { active = false }
  }, [token])

  const query = search.trim().toLowerCase()
  const filteredStudents = students.filter(student => !query || [student.name, student.username, student.email, student.studentId, student.department, student.batch].some(value => value?.toLowerCase().includes(query)))

  return (
    <section style={{ marginBottom: 18, padding: 16, borderRadius: 12, border: '1px solid var(--color-border)', background: panelBackground }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'end', gap: 12, flexWrap: 'wrap', marginBottom: 12 }}>
        <div><div style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--color-accent)', letterSpacing: '0.12em' }}>STUDENT DIRECTORY</div><h2 style={{ margin: '6px 0 4px', fontSize: 20 }}>Registered students</h2><p style={{ margin: 0, color: mutedColor, fontSize: 12 }}>Read-only student profiles</p></div>
        <span className="status-badge neutral">{students.length} students</span>
      </div>
      <input aria-label="Search registered students" value={search} onChange={event => setSearch(event.target.value)} placeholder="Search student name, ID, username, email, department, or batch" style={{ width: '100%', boxSizing: 'border-box', padding: '10px 12px', border: '1px solid var(--color-border)', borderRadius: 8, background: theme === 'light' ? '#fff' : '#0b1220', color: textColor, marginBottom: 12 }} />
      {error && <div role="alert" style={{ marginBottom: 10, color: '#fda4af', fontSize: 12 }}>{error}</div>}
      {isLoading ? <div style={{ color: mutedColor, fontSize: 12 }}>Loading students...</div> : filteredStudents.length ? (
        <div style={{ display: 'grid', gap: 8 }}>
          {filteredStudents.map(student => <article key={student.id} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10, padding: 12, borderRadius: 8, border: '1px solid var(--color-border)', minWidth: 0, overflowWrap: 'anywhere' }}>
            <div><div style={{ fontSize: 10, color: mutedColor }}>NAME</div><strong>{student.name}</strong></div>
            <div><div style={{ fontSize: 10, color: mutedColor }}>STUDENT ID</div><span>{student.studentId || '—'}</span></div>
            <div><div style={{ fontSize: 10, color: mutedColor }}>EMAIL</div><span>{student.email}</span></div>
            <div><div style={{ fontSize: 10, color: mutedColor }}>DEPARTMENT</div><span>{student.department || '—'}</span></div>
            <div><div style={{ fontSize: 10, color: mutedColor }}>BATCH</div><span>{student.batch || '—'}</span></div>
          </article>)}
        </div>
      ) : <div style={{ color: mutedColor, padding: 16, textAlign: 'center', border: '1px solid var(--color-border)', borderRadius: 8 }}>No registered students match your search.</div>}
    </section>
  )
}

function AuthorityUsersPanel({ theme, token }: { theme: 'dark' | 'light'; token: string }) {
  const [users, setUsers] = useState<ManagedUser[]>([])
  const [search, setSearch] = useState('')
  const [roleFilter, setRoleFilter] = useState<'all' | ManagedUser['role']>('all')
  const [isLoading, setIsLoading] = useState(true)
  const [removingId, setRemovingId] = useState('')
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const textColor = theme === 'light' ? '#111827' : '#edf3ff'
  const mutedColor = theme === 'light' ? '#5d6b85' : '#bac5ea'
  const panelBackground = theme === 'light' ? '#ffffff' : 'rgba(15,23,42,0.82)'

  useEffect(() => {
    let active = true
    setIsLoading(true)
    fetchManagedUsers(token)
      .then(result => {
        if (active) setUsers(result.users)
      })
      .catch((requestError: any) => {
        if (active) setError(requestError?.message || 'Unable to load accounts.')
      })
      .finally(() => {
        if (active) setIsLoading(false)
      })
    return () => { active = false }
  }, [token])

  const removeUser = async (user: ManagedUser) => {
    if (!window.confirm(`Remove ${user.name}'s ${user.role} account? This cannot be undone.`)) return
    setRemovingId(user.id)
    setError('')
    setMessage('')
    try {
      await removeManagedUser(token, user.id)
      setUsers(current => current.filter(item => item.id !== user.id))
      setMessage(`${user.name}'s account was removed.`)
    } catch (requestError: any) {
      setError(requestError?.message || 'Unable to remove account.')
    } finally {
      setRemovingId('')
    }
  }

  const filteredUsers = users.filter(user => {
    if (roleFilter !== 'all' && user.role !== roleFilter) return false
    const query = search.trim().toLowerCase()
    return !query || [user.name, user.username, user.email, user.userId, user.studentId, user.department].some(value => value?.toLowerCase().includes(query))
  })

  return (
    <main style={{ minHeight: '100dvh', padding: 24, color: textColor }}>
      <div style={{ maxWidth: 1120, margin: '0 auto' }}>
        <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'end', gap: 16, flexWrap: 'wrap', marginBottom: 20 }}>
          <div>
            <div style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--color-accent)', letterSpacing: '0.12em' }}>AUTHORITY</div>
            <h1 style={{ margin: '8px 0 6px', fontSize: 28 }}>System accounts</h1>
            <p style={{ margin: 0, color: mutedColor }}>Manage student, teacher, and Head of Department accounts.</p>
          </div>
          <span className="status-badge neutral">{users.length} accounts</span>
        </header>

        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 14 }}>
          <input aria-label="Search accounts" value={search} onChange={event => setSearch(event.target.value)} placeholder="Search name, username, email, or ID" style={{ flex: '1 1 280px', minWidth: 0, padding: '10px 12px', border: '1px solid var(--color-border)', borderRadius: 8, background: theme === 'light' ? '#fff' : '#0b1220', color: textColor }} />
          <select aria-label="Filter accounts by role" value={roleFilter} onChange={event => setRoleFilter(event.target.value as typeof roleFilter)} style={{ padding: '10px 12px', border: '1px solid var(--color-border)', borderRadius: 8, background: theme === 'light' ? '#fff' : '#0b1220', color: textColor }}>
            <option value="all">All roles</option>
            <option value="student">Students</option>
            <option value="teacher">Teachers</option>
            <option value="deptHead">Heads of Department</option>
          </select>
        </div>

        <AuthorityOperationsOverview users={users} theme={theme} />

        {error && <div role="alert" style={{ marginBottom: 12, color: '#fda4af' }}>{error}</div>}
        {message && <div role="status" style={{ marginBottom: 12, color: 'var(--color-accent)' }}>{message}</div>}
        {isLoading ? <div style={{ color: mutedColor }}>Loading accounts...</div> : filteredUsers.length ? (
          <div style={{ display: 'grid', gap: 8 }}>
            {filteredUsers.map(user => (
              <section key={user.id} style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) auto', gap: 14, alignItems: 'center', padding: 14, border: '1px solid var(--color-border)', borderRadius: 8, background: panelBackground }}>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10, minWidth: 0, overflowWrap: 'anywhere' }}>
                  <div style={{ minWidth: 0 }}><div style={{ fontSize: 10, color: mutedColor }}>NAME</div><strong>{user.name}</strong></div>
                  <div style={{ minWidth: 0 }}><div style={{ fontSize: 10, color: mutedColor }}>USERNAME</div><span>{user.username}</span></div>
                  <div style={{ minWidth: 0, overflowWrap: 'anywhere' }}><div style={{ fontSize: 10, color: mutedColor }}>EMAIL</div><span>{user.email}</span></div>
                  <div style={{ minWidth: 0 }}><div style={{ fontSize: 10, color: mutedColor }}>ROLE</div><span>{user.role === 'deptHead' ? 'Head of Department' : user.role}</span></div>
                  <div style={{ minWidth: 0 }}><div style={{ fontSize: 10, color: mutedColor }}>DEPARTMENT</div><span>{user.department || '—'}</span></div>
                  <div style={{ minWidth: 0 }}><div style={{ fontSize: 10, color: mutedColor }}>ACCESS</div><span>{user.role === 'teacher' && !user.isApproved ? 'Awaiting HOD approval' : 'Active'}</span></div>
                  <div style={{ minWidth: 0 }}><div style={{ fontSize: 10, color: mutedColor }}>ID</div><span>{user.studentId || user.userId || '—'}</span></div>
                </div>
                <button type="button" className="action-button subtle" disabled={Boolean(removingId)} onClick={() => void removeUser(user)} style={{ color: '#dc2626', borderColor: 'rgba(220,38,38,0.32)' }}>
                  {removingId === user.id ? 'Removing...' : 'Remove'}
                </button>
              </section>
            ))}
          </div>
        ) : <div style={{ padding: 20, border: '1px solid var(--color-border)', borderRadius: 8, background: panelBackground, color: mutedColor }}>No accounts match this filter.</div>}
      </div>
    </main>
  )
}

function DeptHeadApprovalPanel({ theme, token }: { theme: 'dark' | 'light'; token: string }) {
  const [department, setDepartment] = useState('')
  const [pendingTeachers, setPendingTeachers] = useState<{ id: string; name: string; email: string; username: string; userId: string | null; department: string; designation: string | null; idCardImage: string | null; createdAt: string | null }[]>([])
  const [decisionHistory, setDecisionHistory] = useState<{ id: string; teacherName: string; teacherEmail: string; teacherUsername: string; teacherUserId: string | null; designation: string | null; decision: 'approved' | 'rejected'; decidedAt: string | null }[]>([])
  const [activeSection, setActiveSection] = useState<'requests' | 'history'>('requests')
  const [isLoading, setIsLoading] = useState(true)
  const [reviewingId, setReviewingId] = useState('')
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const panelBackground = theme === 'light' ? '#ffffff' : 'rgba(15,23,42,0.82)'
  const textColor = theme === 'light' ? '#111827' : '#edf3ff'
  const mutedColor = theme === 'light' ? '#5d6b85' : '#bac5ea'

  const loadPendingRequests = useCallback(async () => {
    setIsLoading(true)
    try {
      const [result, historyResult] = await Promise.all([
        fetchDeptHeadPendingRequests(token),
        fetchDeptHeadDecisionHistory(token),
      ])
      setDepartment(result.department)
      setPendingTeachers(result.pendingRequests)
      setDecisionHistory(historyResult.history)
      setError('')
    } catch (requestError: any) {
      setError(requestError?.message || 'Unable to load teacher requests.')
    } finally {
      setIsLoading(false)
    }
  }, [token])

  useEffect(() => {
    void loadPendingRequests()
  }, [loadPendingRequests])

  const reviewTeacher = async (teacherId: string, decision: 'approve' | 'reject') => {
    setReviewingId(teacherId)
    setError('')
    setMessage('')
    try {
      const result = decision === 'approve'
        ? await approveDeptHeadTeacher(token, teacherId)
        : await rejectDeptHeadTeacher(token, teacherId)
      setPendingTeachers(teachers => teachers.filter(teacher => teacher.id !== teacherId))
      const historyResult = await fetchDeptHeadDecisionHistory(token)
      setDecisionHistory(historyResult.history)
      setMessage(result.message)
    } catch (approvalError: any) {
      setError(approvalError?.message || `Unable to ${decision} teacher.`)
    } finally {
      setReviewingId('')
    }
  }

  return (
    <main style={{ minHeight: '100dvh', padding: 28, background: theme === 'light' ? '#f5f8ff' : '#070b14', color: textColor }}>
      <div style={{ maxWidth: 900, margin: '0 auto' }}>
        <div style={{ marginBottom: 24 }}>
          <div style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--color-accent)', letterSpacing: '0.12em' }}>DEPARTMENT HEAD</div>
          <h1 style={{ margin: '8px 0 6px', fontSize: 30 }}>Teacher approvals</h1>
          <p style={{ margin: 0, color: mutedColor }}>{department ? `Pending requests for ${department}` : 'Loading department assignment...'}</p>
          <button type="button" onClick={() => void loadPendingRequests()} disabled={isLoading} style={{ marginTop: 12, border: '1px solid var(--color-border)', borderRadius: 8, background: panelBackground, color: textColor, padding: '8px 12px', cursor: 'pointer' }}>{isLoading ? 'Refreshing...' : 'Refresh requests'}</button>
          <div style={{ display: 'flex', gap: 8, marginTop: 16 }}>
            <button type="button" className={`action-button ${activeSection === 'requests' ? 'primary' : 'subtle'}`} onClick={() => setActiveSection('requests')}>Teacher requests</button>
            <button type="button" className={`action-button ${activeSection === 'history' ? 'primary' : 'subtle'}`} onClick={() => setActiveSection('history')}>Decision history</button>
          </div>
        </div>
        {error && <div role="alert" style={{ marginBottom: 14, color: '#fda4af', fontSize: 13 }}>{error}</div>}
        {message && <div role="status" style={{ marginBottom: 14, color: 'var(--color-accent)', fontSize: 13 }}>{message}</div>}
        {activeSection === 'history' ? (
          !decisionHistory.length ? <div style={{ padding: 22, borderRadius: 8, background: panelBackground, border: '1px solid var(--color-border)', color: mutedColor }}>No teacher decisions recorded yet.</div> : (
            <div style={{ display: 'grid', gap: 12 }}>
              {decisionHistory.map(record => (
                <section key={record.id} style={{ padding: 16, borderRadius: 8, background: panelBackground, border: '1px solid var(--color-border)', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 12 }}>
                  <div><div style={{ fontSize: 10, color: mutedColor }}>TEACHER</div><strong>{record.teacherName}</strong></div>
                  <div><div style={{ fontSize: 10, color: mutedColor }}>USERNAME / ID</div><strong>{record.teacherUsername}{record.teacherUserId ? ` / ${record.teacherUserId}` : ''}</strong></div>
                  <div><div style={{ fontSize: 10, color: mutedColor }}>EMAIL</div><strong>{record.teacherEmail}</strong></div>
                  <div><div style={{ fontSize: 10, color: mutedColor }}>DESIGNATION</div><strong>{record.designation || 'Not provided'}</strong></div>
                  <div><div style={{ fontSize: 10, color: mutedColor }}>DECISION</div><strong style={{ color: record.decision === 'approved' ? '#22c55e' : '#fb7185' }}>{record.decision === 'approved' ? 'Approved' : 'Rejected'}</strong></div>
                  <div><div style={{ fontSize: 10, color: mutedColor }}>DECIDED</div><strong>{record.decidedAt ? new Date(record.decidedAt).toLocaleString() : 'Not available'}</strong></div>
                </section>
              ))}
            </div>
          )
        ) : isLoading ? <div style={{ color: mutedColor }}>Loading pending requests...</div> : !pendingTeachers.length ? (
          <div style={{ padding: 22, borderRadius: 8, background: panelBackground, border: '1px solid var(--color-border)', color: mutedColor }}>No pending teacher registrations.</div>
        ) : (
          <div style={{ display: 'grid', gap: 12 }}>
            {pendingTeachers.map(teacher => (
              <section key={teacher.id} style={{ padding: 18, borderRadius: 8, background: panelBackground, border: '1px solid var(--color-border)', display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(190px, 260px)', gap: 18 }}>
                <div style={{ display: 'grid', gap: 16 }}>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12 }}>
                    <div><div style={{ fontSize: 10, color: mutedColor }}>NAME</div><strong>{teacher.name}</strong></div>
                    <div><div style={{ fontSize: 10, color: mutedColor }}>USERNAME</div><strong>{teacher.username}</strong></div>
                    <div><div style={{ fontSize: 10, color: mutedColor }}>EMAIL</div><strong>{teacher.email}</strong></div>
                    <div><div style={{ fontSize: 10, color: mutedColor }}>DEPARTMENT</div><strong>{teacher.department}</strong></div>
                    <div><div style={{ fontSize: 10, color: mutedColor }}>DESIGNATION</div><strong>{teacher.designation || 'Not provided'}</strong></div>
                    <div><div style={{ fontSize: 10, color: mutedColor }}>REGISTERED</div><strong>{teacher.createdAt ? new Date(teacher.createdAt).toLocaleString() : 'Not available'}</strong></div>
                  </div>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <button type="button" className="action-button primary" disabled={Boolean(reviewingId)} onClick={() => void reviewTeacher(teacher.id, 'approve')}>
                      {reviewingId === teacher.id ? 'Saving...' : 'Accept teacher'}
                    </button>
                    <button type="button" className="action-button subtle" disabled={Boolean(reviewingId)} onClick={() => void reviewTeacher(teacher.id, 'reject')}>
                      {reviewingId === teacher.id ? 'Saving...' : 'Reject request'}
                    </button>
                  </div>
                </div>
                {teacher.idCardImage ? <a href={teacher.idCardImage} target="_blank" rel="noreferrer" aria-label={`Open ${teacher.name}'s approval photo`} style={{ display: 'block', alignSelf: 'start' }}>
                  <img src={teacher.idCardImage} alt={`${teacher.name} teacher approval photo`} style={{ display: 'block', width: '100%', maxHeight: 190, objectFit: 'contain', borderRadius: 4, border: '1px solid var(--color-border)', background: '#fff' }} />
                </a> : <div style={{ minHeight: 100, display: 'grid', placeItems: 'center', border: '1px solid var(--color-border)', borderRadius: 4, color: mutedColor, fontSize: 12 }}>No card image provided</div>}
              </section>
            ))}
          </div>
        )}
      </div>
    </main>
  )
}

function TeacherProfileEditor({ theme, designation, displayName, profilePhotoUrl, onPhotoChange, onSave }: { theme: 'dark' | 'light'; designation: string; displayName: string; profilePhotoUrl: string; onPhotoChange: (photoUrl: string) => void; onSave: (value: string) => void }) {
  const [value, setValue] = useState(designation)
  const videoRef = useRef<HTMLVideoElement>(null)
  const photoInputRef = useRef<HTMLInputElement>(null)
  const [photoError, setPhotoError] = useState('')
  const [isCameraOpen, setIsCameraOpen] = useState(false)
  const [cameraReady, setCameraReady] = useState(false)
  const [cameraError, setCameraError] = useState('')

  const handleProfilePhoto = (file?: File) => {
    if (!file) return
    if (!file.type.startsWith('image/')) {
      setPhotoError('Choose an image file.')
      return
    }
    if (file.size > 2 * 1024 * 1024) {
      setPhotoError('Choose an image smaller than 2 MB.')
      return
    }
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result !== 'string') return
      onPhotoChange(reader.result)
      setPhotoError('')
    }
    reader.onerror = () => setPhotoError('Unable to read this image. Try another file.')
    reader.readAsDataURL(file)
  }

  useEffect(() => {
    if (!isCameraOpen) {
      setCameraReady(false)
      return
    }

    let cancelled = false
    let stream: MediaStream | null = null
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('Camera access is unavailable in this browser. Use Choose from device instead.')
      return () => undefined
    }

    setCameraError('')
    void navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' }, audio: false })
      .then(cameraStream => {
        if (cancelled) {
          cameraStream.getTracks().forEach(track => track.stop())
          return
        }
        stream = cameraStream
        if (videoRef.current) {
          videoRef.current.srcObject = cameraStream
          void videoRef.current.play().catch(() => setCameraError('Unable to start the camera preview.'))
        }
      })
      .catch(() => setCameraError('Allow camera access in your browser settings, then try again.'))

    return () => {
      cancelled = true
      stream?.getTracks().forEach(track => track.stop())
      if (videoRef.current) videoRef.current.srcObject = null
    }
  }, [isCameraOpen])

  const captureProfilePhoto = () => {
    const video = videoRef.current
    if (!video?.videoWidth || !video.videoHeight) return
    const scale = Math.min(1, 960 / Math.max(video.videoWidth, video.videoHeight))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(video.videoWidth * scale)
    canvas.height = Math.round(video.videoHeight * scale)
    const context = canvas.getContext('2d')
    if (!context) {
      setCameraError('Unable to capture the photo. Please try again.')
      return
    }
    context.drawImage(video, 0, 0, canvas.width, canvas.height)
    onPhotoChange(canvas.toDataURL('image/jpeg', 0.82))
    setPhotoError('')
    setIsCameraOpen(false)
  }

  return (
    <div className="glass-panel" style={{ padding: 18, borderRadius: 18 }}>
      {isCameraOpen && <div role="dialog" aria-modal="true" aria-labelledby="teacher-camera-title" onClick={event => { if (event.target === event.currentTarget) setIsCameraOpen(false) }} onKeyDown={event => { if (event.key === 'Escape') setIsCameraOpen(false) }} style={{ position: 'fixed', inset: 0, zIndex: 100, display: 'grid', placeItems: 'center', padding: 20, background: 'rgba(2,6,23,0.78)', backdropFilter: 'blur(8px)' }}>
        <div style={{ width: 'min(100%, 520px)', padding: 18, borderRadius: 14, border: '1px solid var(--color-border-bright)', background: 'var(--color-surface)', color: 'var(--color-text)', boxShadow: '0 24px 80px rgba(0,0,0,0.45)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginBottom: 12 }}>
            <div>
              <div id="teacher-camera-title" style={{ fontSize: 16, fontWeight: 700 }}>Take a profile photo</div>
              <div style={{ marginTop: 3, fontSize: 12, color: 'var(--color-muted)' }}>Center your face in the camera preview.</div>
            </div>
            <button type="button" className="action-button subtle" aria-label="Close camera" onClick={() => setIsCameraOpen(false)}>Close</button>
          </div>
          {cameraError ? (
            <div role="alert" style={{ display: 'grid', placeItems: 'center', minHeight: 180, padding: 18, borderRadius: 10, background: 'var(--color-bg)', color: 'var(--color-amber)', textAlign: 'center', fontSize: 13 }}>{cameraError}</div>
          ) : (
            <video ref={videoRef} autoPlay playsInline muted onLoadedMetadata={() => setCameraReady(true)} style={{ display: 'block', width: '100%', maxHeight: '62vh', aspectRatio: '4 / 3', objectFit: 'cover', borderRadius: 10, background: '#000000' }} />
          )}
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 14 }}>
            {cameraError && <button type="button" className="action-button subtle" onClick={() => { setCameraError(''); setIsCameraOpen(false); window.setTimeout(() => setIsCameraOpen(true), 0) }}>Try again</button>}
            <button type="button" className="action-button primary" onClick={captureProfilePhoto} disabled={!cameraReady} style={{ opacity: cameraReady ? 1 : 0.55, cursor: cameraReady ? 'pointer' : 'not-allowed' }}>Capture photo</button>
          </div>
        </div>
      </div>}
      <div style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--color-accent)', letterSpacing: '0.12em' }}>TEACHER PROFILE</div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap', marginTop: 12 }}>
        <ProfilePhotoPreview photoUrl={profilePhotoUrl} name={displayName} theme={theme} size={68} />
        <div style={{ flex: '1 1 220px' }}>
          <div style={{ display: 'flex', gap: 7, flexWrap: 'wrap' }}>
            <input ref={photoInputRef} type="file" accept="image/*" aria-label="Choose a profile photo" onChange={event => handleProfilePhoto(event.target.files?.[0])} style={{ display: 'none' }} />
            <button type="button" className="action-button subtle" onClick={() => { setCameraError(''); setIsCameraOpen(true) }} style={{ padding: '6px 9px', fontSize: 11 }}>Take a photo</button>
            <button type="button" className="action-button subtle" onClick={() => photoInputRef.current?.click()} style={{ padding: '6px 9px', fontSize: 11 }}>Choose from device</button>
          </div>
          {photoError && <div role="alert" style={{ marginTop: 6, color: '#f43f5e', fontSize: 11 }}>{photoError}</div>}
        </div>
        <label style={{ display: 'grid', gap: 6, flex: '1 1 260px' }}><span style={{ fontSize: 11, color: 'var(--color-muted)' }}>Designation</span><input value={value} onChange={event => setValue(event.target.value)} placeholder="e.g. Assistant Professor" style={{ background: theme === 'light' ? '#ffffff' : '#0b1220', border: '1px solid var(--color-border)', borderRadius: 9, color: 'var(--color-text)', padding: '10px 12px' }} /></label>
        <button type="button" className="action-button primary" onClick={() => onSave(value.trim())}>Update designation</button>
      </div>
    </div>
  )
}

export default function App() {
  const [view, setView] = useState<View>('dashboard')
  const [routePath, setRoutePath] = useState(() => window.location.pathname || '/login')
  const [role, setRole] = useState<Role>('teacher')
  const [isLoggedIn, setIsLoggedIn] = useState(false)
  const [deptHeadToken, setDeptHeadToken] = useState('')
  const [authorityToken, setAuthorityToken] = useState('')
  const [teacherToken, setTeacherToken] = useState('')
  const [studentToken, setStudentToken] = useState('')
  const [isLoading, setIsLoading] = useState(false)
  const [studentProfile, setStudentProfile] = useState<StudentProfile>(STUDENT_PROFILES.student)
  const [studentVerified, setStudentVerified] = useState(false)
  const [authenticatedTeacherName, setAuthenticatedTeacherName] = useState('')
  const [authenticatedTeacherUsername, setAuthenticatedTeacherUsername] = useState('')
  const [teacherProfilePhotoUrl, setTeacherProfilePhotoUrl] = useState('')
  const [teacherDesignation, setTeacherDesignation] = useState('')
  const [problemRequests, setProblemRequests] = useState<StudentProblemRequest[]>([])
  const [enrollmentRequests, setEnrollmentRequests] = useState<EnrollmentRequest[]>([])
  const [activeSessionIds, setActiveSessionIds] = useState<string[]>([])
  const [registeredAccounts, setRegisteredAccounts] = useState<RegisteredAccount[]>([
    {
      username: 'teacher',
      password: 'teacher123',
      role: 'teacher',
      displayName: 'Dr. Elena Vasquez',
      email: 'demo.teacher@metrouni.edu.bd',
      department: 'CSE',
      designation: 'Assistant Professor',
      isApproved: true,
      isVerified: true,
    },
    {
      username: 'student',
      password: 'student123',
      role: 'student',
      displayName: 'Demo Student',
      email: 'demo.student@example.com',
      isVerified: true,
      profile: {
        username: 'demo_student',
        name: 'Demo Student',
        studentId: '456-789-012',
        email: 'demo.student@example.com',
        enrolledCourses: ['CS 4821'],
        teacherName: 'CSE Department Teacher',
        teacherDepartment: 'CSE',
        teacherOfficeHours: 'Contact instructor',
      },
    },
    {
      username: 'authority',
      password: 'authority123',
      role: 'authority',
      displayName: 'Demo Authority',
      email: 'metrouni.edu.bd1@gmail.com',
      isApproved: true,
      isVerified: true,
    },
  ])
  const [courseCatalog, setCourseCatalog] = useState<Session[]>(SESSIONS)
  const [loginUsername, setLoginUsername] = useState('')
  const [loginPassword, setLoginPassword] = useState('')
  const [loginError, setLoginError] = useState('')
  const [otpChallenge, setOtpChallenge] = useState<{ kind: 'signin' | 'register'; username: string; role: Role; code?: string; expiresAt: number; attempts: number; serverAccount?: { name: string; email: string; department?: string; batch?: string; designation?: string; isApproved?: boolean }; authToken?: string } | null>(null)
  const [pendingRegistration, setPendingRegistration] = useState<{ name: string; email: string; studentId: string; department: string; batch: string; designation: string; password: string; userId?: string; muIdCardUrl?: string } | null>(null)
  const [devOtpCode, setDevOtpCode] = useState('')
  const [otpHint, setOtpHint] = useState('A verification code will be sent to your registered contact.')
  const [now, setNow] = useState(new Date())
  const [scanToast, setScanToast] = useState<string | null>(null)

  useEffect(() => {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => undefined)
    }
  }, [])
  const [reportOpen, setReportOpen] = useState(false)
  const [soundEnabled, setSoundEnabled] = useState(true)
  const [theme, setTheme] = useState<'dark' | 'light'>('dark')
  const [opsToggles, setOpsToggles] = useState({ autoRotate: true, alerts: true, broadcast: true })

  useEffect(() => {
    const background = theme === 'light' ? '#f5f8ff' : '#070b14'
    document.documentElement.style.background = background
    document.body.style.background = background
  }, [theme])

  const themeVars = theme === 'dark'
    ? {
        ['--color-bg' as any]: '#070b14',
        ['--color-surface' as any]: '#101827',
        ['--color-surface-2' as any]: '#172033',
        ['--color-border' as any]: 'rgba(148, 163, 184, 0.18)',
        ['--color-border-bright' as any]: 'rgba(148, 163, 184, 0.3)',
        ['--color-accent' as any]: '#00e87a',
        ['--color-accent-dim' as any]: 'rgba(0, 232, 122, 0.12)',
        ['--color-accent-glow' as any]: 'rgba(0, 232, 122, 0.42)',
        ['--color-purple' as any]: '#8b5cf6',
        ['--color-purple-dim' as any]: 'rgba(139, 92, 246, 0.14)',
        ['--color-amber' as any]: '#fbbf24',
        ['--color-red' as any]: '#f43f5e',
        ['--color-text' as any]: '#edf3ff',
        ['--color-muted' as any]: '#7d89a9',
        ['--color-subtle' as any]: '#bac5ea',
        ['--control-bg' as any]: '#0b1220',
        ['--control-text' as any]: '#f8fafc',
      }
    : {
        ['--color-bg' as any]: '#f5f8ff',
        ['--color-surface' as any]: '#ffffff',
        ['--color-surface-2' as any]: '#eef4ff',
        ['--color-border' as any]: 'rgba(118, 138, 176, 0.2)',
        ['--color-border-bright' as any]: 'rgba(91, 117, 168, 0.34)',
        ['--color-accent' as any]: '#16a34a',
        ['--color-accent-dim' as any]: 'rgba(22, 163, 74, 0.12)',
        ['--color-accent-glow' as any]: 'rgba(22, 163, 74, 0.18)',
        ['--color-purple' as any]: '#5b4ae0',
        ['--color-purple-dim' as any]: 'rgba(91, 74, 224, 0.12)',
        ['--color-amber' as any]: '#d97706',
        ['--color-red' as any]: '#ef4444',
        ['--color-text' as any]: '#111827',
        ['--color-muted' as any]: '#5d6b85',
        ['--color-subtle' as any]: '#334155',
        ['--control-bg' as any]: '#ffffff',
        ['--control-text' as any]: '#111827',
      }

  const emitToast = useCallback((message: string, tone: 'success' | 'warning' | 'tick' = 'success') => {
    setScanToast(message)
    playTone(tone, soundEnabled)
    setTimeout(() => setScanToast(null), 1800)
  }, [soundEnabled])

  const navigate = useCallback((path: string) => {
    window.history.pushState({}, '', path)
    setRoutePath(path)
  }, [])

  useEffect(() => {
    const handlePopState = () => setRoutePath(window.location.pathname || '/login')
    window.addEventListener('popstate', handlePopState)
    return () => window.removeEventListener('popstate', handlePopState)
  }, [])

  const handleStudentEnroll = useCallback((secretCode: string) => {
    const course = courseCatalog.find(item => item.joinCode?.toUpperCase() === secretCode.trim().toUpperCase())
    if (!course || !activeSessionIds.includes(course.id)) {
      emitToast('Invalid secret code', 'warning')
      return false
    }
    const existing = enrollmentRequests.find(request => request.course === course.course && request.studentId === studentProfile.studentId)
    if (existing) {
      emitToast(`Request status: ${existing.status.toUpperCase()}`, 'warning')
      return false
    }
    const request: EnrollmentRequest = { id: `enrollment-${Date.now()}`, studentName: studentProfile.name, studentId: studentProfile.studentId, studentDepartment: 'CSE', course: course.course, courseTitle: course.title, courseDepartment: course.department || 'CSE', section: course.section || 'A', teacher: course.instructor, isCrossDept: (course.department || 'CSE') !== 'CSE', status: 'pending' }
    setEnrollmentRequests(previous => [...previous, request])
    emitToast('Secret code verified. Request sent to teacher.', 'success')
    return true
  }, [activeSessionIds, courseCatalog, emitToast, enrollmentRequests, studentProfile])

  const handleReviewEnrollment = useCallback((id: string, status: 'approved' | 'rejected') => {
    const request = enrollmentRequests.find(item => item.id === id)
    if (!request) return
    setEnrollmentRequests(previous => previous.map(item => item.id === id ? { ...item, status } : item))
    if (status === 'approved' && request.studentId === studentProfile.studentId) {
      setStudentProfile(profile => ({ ...profile, enrolledCourses: profile.enrolledCourses.includes(request.course) ? profile.enrolledCourses : [...profile.enrolledCourses, request.course], teacherName: request.teacher, teacherDepartment: request.courseDepartment, teacherOfficeHours: 'Contact instructor' }))
    }
    emitToast(`Enrollment ${status}`, status === 'approved' ? 'success' : 'warning')
  }, [emitToast, enrollmentRequests, studentProfile.studentId])

  const handleRemoveEnrolledStudent = useCallback((studentId: string, course: string) => {
    setStudentProfile(profile => profile.studentId === studentId ? { ...profile, enrolledCourses: profile.enrolledCourses.filter(item => item !== course) } : profile)
    setEnrollmentRequests(previous => previous.map(request => request.studentId === studentId && request.course === course ? { ...request, status: 'rejected' } : request))
    emitToast('Student removed from course', 'warning')
  }, [emitToast])

  const handleSessionStateChange = useCallback((sessionId: string, active: boolean) => {
    setActiveSessionIds(previous => active
      ? previous.includes(sessionId) ? previous : [...previous, sessionId]
      : previous.filter(id => id !== sessionId))
  }, [])

  const handleSubmitProblem = useCallback((request: Omit<StudentProblemRequest, 'id' | 'status'>) => {
    setProblemRequests(previous => [...previous, { ...request, id: `request-${Date.now()}`, status: 'pending' }])
    emitToast('Problem sent to the course teacher', 'success')
  }, [emitToast])

  const handleStudentProfilePhotoChange = useCallback((photoUrl: string) => {
    try {
      localStorage.setItem(`qr-student-profile-photo:${normalizeStudentId(studentProfile.studentId)}`, photoUrl)
      setStudentProfile(profile => ({ ...profile, profilePhotoUrl: photoUrl }))
      emitToast('Profile picture updated', 'success')
    } catch {
      emitToast('Unable to save this picture on the device', 'warning')
    }
  }, [emitToast, studentProfile.studentId])

  const handleRegister = useCallback(async (name: string, email: string, studentId: string, department: string, batch: string, designation: string, confirmPassword: string, muIdCardUrl = '', userId = '') => {
    const username = normalizeUsername(loginUsername)
    const cleanName = name.trim()
    const cleanEmail = email.trim().toLowerCase()
    const cleanStudentId = studentId.trim().toUpperCase()
    const passwordError = validatePassword(loginPassword)
    if (!cleanName || !cleanEmail || !username || !loginPassword || loginPassword !== confirmPassword || (role === 'student' && (!cleanStudentId || !department.trim() || !batch.trim() || !muIdCardUrl)) || (['teacher', 'deptHead'].includes(role) && !department.trim()) || (role === 'teacher' && (!designation.trim() || !muIdCardUrl))) {
      setLoginError('Complete all fields and make sure both passwords match.')
      return
    }
    if (!isValidEmail(cleanEmail)) {
      setLoginError('Enter a valid email address.')
      return
    }
    if (role === 'deptHead' && !/^hod\.dept\.metrouni\.bd[1-9]\d*@gmail\.com$/i.test(cleanEmail)) {
      setLoginError('HOD registration requires a Gmail address such as hod.dept.metrouni.bd1@gmail.com.')
      return
    }
    if (role !== 'deptHead' && /^hod\.dept\.metrouni\.bd[1-9]\d*@gmail\.com$/i.test(cleanEmail)) {
      setLoginError('The hod.dept.metrouni.bd numbered Gmail pattern is reserved for Head of Department accounts.')
      return
    }
    if (role === 'student' && (!/^\d{3}-\d{3}-\d{3}$/.test(cleanStudentId))) {
      setLoginError('Use the MU Student ID format 000-000-000.')
      return
    }
    if (!/^[a-z0-9._-]{3,32}$/.test(username)) {
      setLoginError('Username must be 3-32 characters using letters, numbers, dots, underscores, or hyphens.')
      return
    }
    if (passwordError) {
      setLoginError(passwordError)
      return
    }
    if (registeredAccounts.some(account => normalizeUsername(account.username) === username || account.email === cleanEmail)) {
      setLoginError('That username or email is already registered.')
      return
    }

    const profile = role === 'student' ? {
      username,
      name: cleanName,
      studentId: cleanStudentId,
      email: cleanEmail,
      enrolledCourses: [],
      teacherName: 'Not enrolled',
      teacherDepartment: 'Course faculty',
      teacherOfficeHours: 'Contact instructor',
    } : undefined
    setIsLoading(true)
    setLoginError('')
    try {
      const response = await requestRegistrationOtp({ name: cleanName, email: cleanEmail, username, password: loginPassword, role: role === 'authority' ? 'admin' : role, studentId: cleanStudentId || undefined, userId: userId.trim() || undefined, department: department.trim() || undefined, batch: batch.trim() || undefined, designation: designation.trim() || undefined, muIdCardUrl: muIdCardUrl || undefined })
      const devCode = response?.devCode
      setPendingRegistration({ name: cleanName, email: cleanEmail, studentId: cleanStudentId, department: department.trim(), batch: batch.trim(), designation: designation.trim(), password: loginPassword, userId: userId.trim(), muIdCardUrl })
      setOtpChallenge({ kind: 'register', username, role, expiresAt: Date.now() + 10 * 60 * 1000, attempts: 0 })
      setOtpHint(devCode ? `Development registration code: ${devCode}. Use it to finish setup in this environment.` : `A verification code was sent to ${cleanEmail}. It expires in 10 minutes.`)
      setDevOtpCode(devCode || '')
      setLoginPassword('')
      setLoginError(devCode ? `Development code: ${devCode}. Enter it below to complete setup.` : 'Check your email and enter the registration code.')
    } catch (error: any) {
      setLoginError(error?.message || 'Unable to send registration code.')
    } finally {
      setIsLoading(false)
    }
  }, [loginPassword, loginUsername, registeredAccounts, role])

  const handleLogin = useCallback(async () => {
    if (isLoading) return

    const username = normalizeUsername(loginUsername)
    const failureKey = `${role}:${username}`
    const failure = authFailures.get(failureKey)
    if (failure && failure.lockedUntil > Date.now()) {
      const seconds = Math.ceil((failure.lockedUntil - Date.now()) / 1000)
      setLoginError(`Too many failed attempts. Try again in ${seconds} seconds.`)
      return
    }
    if (!username || (role !== 'authority' && !loginPassword)) {
      setLoginError(role === 'authority' ? 'Enter your authority email.' : 'Enter your username and password.')
      return
    }

    if (role === 'deptHead') {
      setIsLoading(true)
      setLoginError('')
      try {
        const result = await loginDeptHead(username, loginPassword)
        setDeptHeadToken(result.token)
        setLoginUsername('')
        setLoginPassword('')
        setIsLoggedIn(true)
        setView('admin')
        navigate('/dept-head/dashboard')
        emitToast('Head of Department logged in', 'success')
      } catch (error: any) {
        setLoginError(error?.message || 'Unable to sign in as Head of Department.')
      } finally {
        setIsLoading(false)
      }
      return
    }

    if (role === 'authority') {
      const authorityEmail = username.trim().toLowerCase()
      if (!/^metrouni\.edu\.bd[1-9]\d*@gmail\.com$/i.test(authorityEmail)) {
        setLoginError('Authority sign-in requires a numbered Gmail address such as metrouni.edu.bd1@gmail.com.')
        return
      }
      setIsLoading(true)
      setLoginError('')
      try {
        const result = await requestAuthorityLoginOtp(username)
        const code = createOtp()
        setOtpChallenge({ kind: 'signin', username, role, code: result.devCode || undefined, expiresAt: Date.now() + 10 * 60 * 1000, attempts: 0 })
        setOtpHint(result.devCode ? `Development OTP: ${result.devCode}.` : 'Enter the 6-digit code sent to your authority email.')
        setDevOtpCode(result.devCode || '')
        setLoginPassword('')
        setLoginError('Enter the authority sign-in code sent to your university email.')
      } catch (error: any) {
        setLoginError(error?.message || 'Unable to send authority sign-in code.')
      } finally {
        setIsLoading(false)
      }
      return
    }

    if (role === 'teacher') {
      setIsLoading(true)
      setLoginError('')
      try {
        const result = await loginTeacher(username, loginPassword)
        setTeacherToken(result.token)
        authFailures.delete(failureKey)
        const serverUser = result.user
        const code = createOtp()
        setRegisteredAccounts(accounts => accounts.map(account => normalizeUsername(account.username) === username
          ? { ...account, displayName: serverUser.name || account.displayName, email: serverUser.email || account.email, department: serverUser.department || account.department, batch: serverUser.batch || account.batch, designation: serverUser.designation || account.designation, isApproved: serverUser.isApproved === true }
          : account))
        setOtpChallenge({ kind: 'signin', username, role, code, expiresAt: Date.now() + 5 * 60 * 1000, attempts: 0, serverAccount: serverUser })
        setOtpHint(`Development OTP: ${code}. In production, deliver this code by email or SMS.`)
        setDevOtpCode(code)
        setLoginPassword('')
        setLoginError('Enter the one-time code to finish signing in.')
      } catch (error: any) {
        const attempts = (failure?.attempts ?? 0) + 1
        authFailures.set(failureKey, { attempts, lockedUntil: attempts >= AUTH_MAX_ATTEMPTS ? Date.now() + AUTH_LOCKOUT_MS : 0 })
        setLoginError(error?.message || 'Unable to sign in as teacher.')
      } finally {
        setIsLoading(false)
      }
      return
    }

    if (role === 'student') {
      setIsLoading(true)
      setLoginError('')
      try {
        const result = await loginStudent(username, loginPassword)
        setStudentToken(result.token)
        const code = createOtp()
        setOtpChallenge({ kind: 'signin', username, role, code, expiresAt: Date.now() + 5 * 60 * 1000, attempts: 0, serverAccount: result.user, authToken: result.token })
        setOtpHint(`Development OTP: ${code}. In production, deliver this code by email or SMS.`)
        setDevOtpCode(code)
        setLoginPassword('')
        setLoginError('Enter the one-time code to finish signing in.')
        authFailures.delete(failureKey)
      } catch (error: any) {
        setLoginError(error?.message || 'Unable to sign in as student.')
      } finally {
        setIsLoading(false)
      }
      return
    }

    setIsLoading(true)
    setLoginError('')

    await new Promise(resolve => setTimeout(resolve, 700))

    const expected = registeredAccounts.find(account => account.role === role && normalizeUsername(account.username) === username && account.password === loginPassword)
    if (expected) {
      if (expected.role === 'teacher' && expected.isApproved !== true) {
        setLoginError(`Your account is awaiting approval by the Head of Department (${expected.department}).`)
        setIsLoading(false)
        return
      }
      authFailures.delete(failureKey)
      const code = createOtp()
      setOtpChallenge({ kind: 'signin', username, role, code, expiresAt: Date.now() + 5 * 60 * 1000, attempts: 0 })
      setOtpHint(`Development OTP: ${code}. In production, deliver this code by email or SMS.`)
      setDevOtpCode(code)
      setLoginPassword('')
      setLoginError('Enter the one-time code to finish signing in.')
      setIsLoading(false)
      return
    } else {
      const attempts = (failure?.attempts ?? 0) + 1
      authFailures.set(failureKey, {
        attempts,
        lockedUntil: attempts >= AUTH_MAX_ATTEMPTS ? Date.now() + AUTH_LOCKOUT_MS : 0,
      })
      setLoginError('Invalid username or password for this role.')
    }

    setIsLoading(false)
  }, [emitToast, isLoading, loginAuthority, loginPassword, loginUsername, navigate, registeredAccounts, role])

  const completeLogin = useCallback((expected: RegisteredAccount) => {
      setIsLoggedIn(true)
      if (role === 'teacher') {
        setAuthenticatedTeacherName(expected.displayName)
        setAuthenticatedTeacherUsername(normalizeUsername(expected.username))
        setTeacherDesignation(expected.designation || '')
        try {
          setTeacherProfilePhotoUrl(localStorage.getItem(`qr-teacher-profile-photo:${normalizeUsername(expected.username)}`) || '')
        } catch {
          setTeacherProfilePhotoUrl('')
        }
      }
      if (expected.role === 'student' && expected.profile) {
        let profile = expected.profile
        try {
          const savedPhoto = localStorage.getItem(`qr-student-profile-photo:${normalizeStudentId(profile.studentId)}`)
          if (savedPhoto) profile = { ...profile, profilePhotoUrl: savedPhoto }
        } catch {}
        setStudentProfile(profile)
      }
      if (expected.role === 'student') setStudentVerified(expected.isVerified === true)
      setLoginUsername('')
      setOtpChallenge(null)
      setDevOtpCode('')
      setOtpHint('A verification code will be sent to your registered contact.')
      const destination = role === 'teacher' ? '/teacher/dashboard' : role === 'authority' ? '/admin/dashboard' : '/student/dashboard'
      setView(role === 'teacher' ? 'dashboard' : role === 'authority' ? 'admin' : 'student')
      navigate(destination)
      emitToast(`${role.charAt(0).toUpperCase() + role.slice(1)} logged in`, 'success')
  }, [emitToast, navigate, role])

  const handleVerifyOtp = useCallback((code: string) => {
    if (!otpChallenge) return
    if (Date.now() > otpChallenge.expiresAt) {
      setOtpChallenge(null)
      setLoginError('OTP expired. Sign in again to request a new code.')
      return
    }
    if (otpChallenge.attempts >= 3) {
      setOtpChallenge(null)
      setLoginError('Too many incorrect OTP attempts. Sign in again.')
      return
    }
    if (otpChallenge.kind === 'register') {
      if (!pendingRegistration) return
      setIsLoading(true)
      void verifyRegistrationOtp(otpChallenge.username, otpChallenge.role === 'authority' ? 'admin' : otpChallenge.role, code)
        .then(() => {
          const profile = otpChallenge.role === 'student' ? { username: otpChallenge.username, name: pendingRegistration.name, studentId: pendingRegistration.studentId, email: pendingRegistration.email, enrolledCourses: [], teacherName: 'Not enrolled', teacherDepartment: 'Course faculty', teacherOfficeHours: 'Contact instructor' } : undefined
          const isApproved = otpChallenge.role !== 'teacher'
          setRegisteredAccounts(accounts => [...accounts, { username: otpChallenge.username, password: pendingRegistration.password, role: otpChallenge.role, displayName: pendingRegistration.name, email: pendingRegistration.email, department: pendingRegistration.department, batch: pendingRegistration.batch, designation: pendingRegistration.designation, isApproved, isVerified: otpChallenge.role === 'student' ? Boolean(pendingRegistration.muIdCardUrl) : true, profile }])
          if (profile) setStudentProfile(profile)
          localStorage.removeItem('qr-registration-draft')
          setPendingRegistration(null)
          setOtpChallenge(null)
          setDevOtpCode('')
          setOtpHint('A verification code will be sent to your registered contact.')
          setLoginError(isApproved ? 'Registration verified. Select Sign In to access your account.' : 'Registration verified. Your teacher account is awaiting HOD approval.')
        })
        .catch((error: any) => setLoginError(error?.message || 'Incorrect registration code.'))
        .finally(() => setIsLoading(false))
      return
    }

    if (otpChallenge.role === 'authority') {
      setIsLoading(true)
      void verifyAuthorityLoginOtp(otpChallenge.username, code)
        .then(result => {
          setAuthorityToken(result.token)
          setOtpChallenge(null)
          setDevOtpCode('')
          setOtpHint('A verification code will be sent to your registered contact.')
          setLoginUsername('')
          setLoginPassword('')
          setIsLoggedIn(true)
          setView('admin')
          navigate('/admin/dashboard')
          emitToast('Authority logged in', 'success')
        })
        .catch((error: any) => {
          setOtpChallenge(current => current ? { ...current, attempts: current.attempts + 1 } : current)
          setLoginError(error?.message || 'Incorrect authority sign-in code.')
        })
        .finally(() => setIsLoading(false))
      return
    }

    if (code !== otpChallenge.code) {
      setOtpChallenge(current => current ? { ...current, attempts: current.attempts + 1 } : current)
      setLoginError(`Incorrect OTP. ${2 - otpChallenge.attempts} attempts remaining.`)
      return
    }

    const localAccount = registeredAccounts.find(account => account.role === otpChallenge.role && normalizeUsername(account.username) === otpChallenge.username)
    const serverAccount = otpChallenge.serverAccount
    const expected = localAccount && serverAccount
      ? { ...localAccount, displayName: serverAccount.name || localAccount.displayName, email: serverAccount.email || localAccount.email, department: serverAccount.department || localAccount.department, batch: serverAccount.batch || localAccount.batch, designation: serverAccount.designation || localAccount.designation, isApproved: serverAccount.isApproved === true }
      : localAccount
    if (!expected) {
      setOtpChallenge(null)
      setLoginError('Account is no longer available.')
      return
    }
    if (otpChallenge.authToken) setStudentToken(otpChallenge.authToken)
    completeLogin(expected)
  }, [completeLogin, otpChallenge, pendingRegistration, registeredAccounts])

  const handleResendOtp = useCallback(() => {
    if (!otpChallenge) return
    if (otpChallenge.kind === 'register') {
      if (!pendingRegistration) return
      setIsLoading(true)
      void requestRegistrationOtp({ name: pendingRegistration.name, email: pendingRegistration.email, username: otpChallenge.username, password: pendingRegistration.password, role: otpChallenge.role === 'authority' ? 'admin' : otpChallenge.role, studentId: pendingRegistration.studentId || undefined, userId: pendingRegistration.userId || undefined, department: pendingRegistration.department || undefined, batch: pendingRegistration.batch || undefined, designation: pendingRegistration.designation || undefined, muIdCardUrl: pendingRegistration.muIdCardUrl })
        .then((response) => {
          const devCode = response?.devCode
          if (devCode) {
            setDevOtpCode(devCode)
            setOtpHint(`Development registration code: ${devCode}. Use it to finish setup in this environment.`)
            setLoginError('A new development code was generated. Enter it to continue.')
            return
          }
          setLoginError('A new verification code was sent to your email.')
        })
        .catch((error: any) => setLoginError(error?.message || 'Unable to resend the email code.'))
        .finally(() => setIsLoading(false))
      return
    }
    if (otpChallenge.role === 'authority') {
      setIsLoading(true)
      void requestAuthorityLoginOtp(otpChallenge.username)
        .then(response => {
          if (response.devCode) {
            setDevOtpCode(response.devCode)
            setOtpHint(`Development authority OTP: ${response.devCode}.`)
          } else {
            setOtpHint('A new 6-digit authority sign-in code was sent to your university email.')
          }
          setLoginError('A new authority sign-in code was generated.')
        })
        .catch((error: any) => setLoginError(error?.message || 'Unable to resend the authority sign-in code.'))
        .finally(() => setIsLoading(false))
      return
    }
    const code = createOtp()
    setOtpChallenge(current => current ? { ...current, code, expiresAt: Date.now() + 5 * 60 * 1000, attempts: 0 } : current)
    setOtpHint(`Development OTP: ${code}. In production, deliver this code by email or SMS.`)
    setLoginError('A new OTP has been generated.')
  }, [otpChallenge, pendingRegistration])

  const handleLogout = useCallback(() => {
    setIsLoggedIn(false)
    setAuthenticatedTeacherName('')
    setAuthenticatedTeacherUsername('')
    setTeacherProfilePhotoUrl('')
    setLoginError('')
    setLoginUsername('')
    setLoginPassword('')
    setDeptHeadToken('')
    setAuthorityToken('')
    setTeacherToken('')
    setStudentToken('')
    setView(role === 'teacher' ? 'dashboard' : role === 'authority' ? 'admin' : 'student')
    navigate('/login')
  }, [navigate, role])

  const updateTeacherDesignation = useCallback((designation: string) => {
    setTeacherDesignation(designation)
    setRegisteredAccounts(accounts => accounts.map(account => account.username === normalizeUsername(loginUsername) || (role === 'teacher' && account.displayName === authenticatedTeacherName) ? { ...account, designation } : account))
    emitToast('Designation updated', 'success')
  }, [authenticatedTeacherName, emitToast, loginUsername, role])

  const updateTeacherProfilePhoto = useCallback((photoUrl: string) => {
    try {
      localStorage.setItem(`qr-teacher-profile-photo:${authenticatedTeacherUsername}`, photoUrl)
      setTeacherProfilePhotoUrl(photoUrl)
      emitToast('Profile picture updated', 'success')
    } catch {
      emitToast('Unable to save this picture on the device', 'warning')
    }
  }, [authenticatedTeacherUsername, emitToast])

  const currentView: View = role === 'student' && view !== 'scanner'
    ? 'student'
    : role !== 'student' && (view === 'scanner' || view === 'student')
      ? role === 'teacher' ? 'dashboard' : 'admin'
      : view
  const loggedInTeacherName = role === 'teacher' ? authenticatedTeacherName : undefined
  const routeRole = routePath.startsWith('/student/')
    ? 'student'
    : routePath.startsWith('/dept-head/')
      ? 'deptHead'
    : routePath.startsWith('/teacher/')
      ? 'teacher'
      : routePath.startsWith('/admin/')
        ? 'admin'
        : null
  const routeView: View = routePath.endsWith('/scanner')
    ? 'scanner'
    : routePath.endsWith('/assistant')
      ? 'assistant'
    : routePath.endsWith('/history')
      ? 'history'
      : routePath.endsWith('/srs')
        ? 'srs'
    : routePath.includes('/student/')
      ? 'student'
      : routePath.includes('/admin/')
        ? 'admin'
        : routePath.includes('/teacher/')
          ? 'dashboard'
          : currentView
  const hasRouteAccess = !routeRole || (routeRole === 'student' && role === 'student') || (routeRole === 'teacher' && role === 'teacher') || (routeRole === 'admin' && role === 'authority') || (routeRole === 'deptHead' && role === 'deptHead')

  const handleNavClick = useCallback((nextView: View) => {
    if (!isLoggedIn) return
    if (role === 'student' && !['student', 'scanner', 'history', 'assistant', 'srs'].includes(nextView)) return
    if (role !== 'student' && (nextView === 'scanner' || nextView === 'student')) return
    setView(nextView)
    const basePath = role === 'student' ? '/student' : role === 'teacher' ? '/teacher' : role === 'deptHead' ? '/dept-head' : '/admin'
    const homeView = role === 'student' ? 'student' : role === 'authority' ? 'admin' : 'dashboard'
    if (nextView === homeView) {
      navigate(`${basePath}/dashboard`)
      return
    }
    navigate(`${basePath}/${nextView}`)
  }, [isLoggedIn, navigate, role])

  const navItems: { id: View; label: string }[] = role === 'student'
    ? [
        { id: 'student', label: 'Dashboard' },
        { id: 'scanner', label: 'Scanner' },
        { id: 'history', label: 'History' },
        { id: 'assistant', label: 'AI Assistant' },
        { id: 'srs', label: 'SRS' },
      ]
    : [
        { id: role === 'authority' ? 'admin' : 'dashboard', label: role === 'authority' ? 'Admin Panel' : 'Dashboard' },
        ...(role === 'authority' ? [] : [{ id: 'history' as const, label: 'History' }]),
        { id: 'srs', label: 'SRS' },
      ]

  const handleCsvExport = useCallback(() => {
    const rows = [
      ['Name', 'Student ID', 'Email', 'Status', 'Check-in Time'],
      ...INITIAL_ATTENDEES.map(person => [person.name, person.studentId, person.email, person.status, person.checkInTime.toISOString()]),
    ]
    const csv = rows.map(row => row.map(value => `"${String(value).replace(/"/g, '""')}"`).join(',')).join('\n')
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = 'attendance-report.csv'
    document.body.appendChild(link)
    link.click()
    link.remove()
    URL.revokeObjectURL(url)
    emitToast('CSV exported')
  }, [emitToast])

  const handleGenerateReport = useCallback(() => {
    setReportOpen(true)
    emitToast('Report generated')
  }, [emitToast])

  const handleOpsToggle = useCallback((key: string) => {
    setOpsToggles(prev => ({ ...prev, [key]: !prev[key as keyof typeof prev] }))
    emitToast(`${key.replace(/([A-Z])/g, ' $1').replace(/^./, c => c.toUpperCase())} updated`, 'tick')
  }, [emitToast])

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000)
    return () => clearInterval(id)
  }, [])

  useEffect(() => {
    let cancelled = false
    let timer: number | undefined

    const syncCheckins = async () => {
      const list = await fetchServerCheckins()
      if (cancelled || !list?.length) return
      list.forEach((entry: any) => {
        window.dispatchEvent(new CustomEvent('qr:checked-in', { detail: entry }))
      })
    }

    void syncCheckins()
    timer = window.setInterval(() => void syncCheckins(), 3000)

    const onVisible = () => {
      if (document.visibilityState === 'visible') void syncCheckins()
    }
    document.addEventListener('visibilitychange', onVisible)

    return () => {
      cancelled = true
      if (timer !== undefined) window.clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [])

  return (
    <div className={`app-shell ${theme === 'light' ? 'light-mode' : 'dark-mode'}`} style={{ ...themeVars, minHeight: '100dvh', backgroundColor: 'var(--color-bg)', color: 'var(--color-text)', fontFamily: 'var(--font-display)' }}>
      <header className="topbar" style={{ borderBottom: '1px solid var(--color-border)', padding: '0 24px', height: 56, display: isLoggedIn ? 'flex' : 'none', alignItems: 'center', justifyContent: 'space-between', backgroundColor: theme === 'dark' ? 'rgba(8, 12, 20, 0.96)' : 'rgba(255, 255, 255, 0.72)', backdropFilter: 'blur(20px)', position: 'sticky', top: 0, zIndex: 50 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <div className="brand-mark" style={{ width: 32, height: 32, background: 'linear-gradient(135deg, var(--color-accent), #7c6af7)', borderRadius: 10, display: 'grid', placeItems: 'center', flexShrink: 0, boxShadow: '0 0 25px rgba(0, 232, 122, 0.35)' }}>
            <svg width="17" height="17" viewBox="0 0 16 16" fill="none">
              <rect x="1" y="1" width="6" height="6" rx="1" stroke="#07130d" strokeWidth="1.5" />
              <rect x="9" y="1" width="6" height="6" rx="1" stroke="#07130d" strokeWidth="1.5" />
              <rect x="1" y="9" width="6" height="6" rx="1" stroke="#07130d" strokeWidth="1.5" />
              <rect x="9" y="9" width="2" height="2" fill="#07130d" />
              <rect x="13" y="9" width="2" height="2" fill="#07130d" />
              <rect x="9" y="13" width="2" height="2" fill="#07130d" />
              <rect x="13" y="13" width="2" height="2" fill="#07130d" />
            </svg>
          </div>
          <span style={{ fontWeight: 700, fontSize: 16, letterSpacing: '-0.04em' }}>QR Attendance</span>
          <span className="mu-term" style={{ fontSize: 11, color: '#8db8df', fontFamily: 'var(--font-mono)' }}>MU · AUTUMN 2026</span>

        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 20 }}>
          <div className="topbar-live" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <span className="blink" style={{ width: 7, height: 7, borderRadius: '50%', backgroundColor: 'var(--color-accent)', display: 'inline-block', boxShadow: '0 0 16px rgba(0, 232, 122, 0.7)' }} />
            <span style={{ fontSize: 12, fontFamily: 'var(--font-mono)', color: 'var(--color-accent)' }}>LIVE</span>
          </div>
          {isLoggedIn && <button type="button" role="switch" aria-checked={soundEnabled} aria-label="Sound effects" title={`Sound ${soundEnabled ? 'on' : 'off'}`} onClick={() => setSoundEnabled(current => !current)} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '6px 9px', border: '1px solid var(--color-border)', borderRadius: 8, background: 'transparent', color: 'var(--color-text)', fontSize: 12, cursor: 'pointer', whiteSpace: 'nowrap' }}>
            Sound {soundEnabled ? 'On' : 'Off'}
          </button>}
          <div className="topbar-clock" style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 2, marginLeft: 'auto' }}>
            <span className="topbar-time" style={{ fontFamily: 'var(--font-mono)', fontSize: 12, color: theme === 'light' ? '#000000' : '#ffffff', fontWeight: 700, letterSpacing: '0.04em' }}>{now.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</span>
            <span className="topbar-date" style={{ fontFamily: 'var(--font-mono)', fontSize: 11, color: theme === 'light' ? '#000000' : '#ffffff', fontWeight: 600 }}>{now.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}</span>
          </div>
        </div>
      </header>

      {isLoggedIn && <nav aria-label="Main navigation" style={{ position: 'sticky', top: 56, zIndex: 49, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: '8px 24px', borderBottom: '1px solid var(--color-border)', background: theme === 'dark' ? 'rgba(8, 12, 20, 0.94)' : 'rgba(255, 255, 255, 0.94)', backdropFilter: 'blur(16px)', flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, overflowX: 'auto', maxWidth: '100%' }}>
          {navItems.map(item => (
            <button key={item.id} type="button" className="action-button subtle" aria-current={routeView === item.id ? 'page' : undefined} onClick={() => handleNavClick(item.id)} style={{ whiteSpace: 'nowrap', borderColor: routeView === item.id ? 'var(--color-accent)' : undefined, color: routeView === item.id ? 'var(--color-accent)' : undefined }}>
              {item.label}
            </button>
          ))}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          {role === 'teacher' && <>
            <button type="button" className="action-button subtle" onClick={handleCsvExport}>Export CSV</button>
            <button type="button" className="action-button subtle" onClick={handleGenerateReport}>Report</button>
          </>}
          <button type="button" className="action-button subtle" aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`} onClick={() => setTheme(current => current === 'dark' ? 'light' : 'dark')}>
            {theme === 'dark' ? 'Light mode' : 'Dark mode'}
          </button>
          <button type="button" className="action-button subtle" onClick={handleLogout}>Sign out</button>
        </div>
      </nav>}

      {reportOpen && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 90, backgroundColor: theme === 'light' ? 'rgba(148, 163, 184, 0.28)' : 'rgba(2,6,23,0.72)', backdropFilter: 'blur(8px)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24 }} onClick={e => { if (e.target === e.currentTarget) setReportOpen(false) }}>
          <div style={{ width: '100%', maxWidth: 600, background: theme === 'light' ? 'linear-gradient(180deg, rgba(255,255,255,0.98), rgba(239,245,255,0.96))' : 'linear-gradient(180deg, rgba(17,24,39,0.98), rgba(9,14,24,0.96))', border: '1px solid var(--color-border)', borderRadius: 20, overflow: 'hidden', boxShadow: theme === 'light' ? '0 28px 80px rgba(15,23,42,0.14)' : '0 28px 80px rgba(2,6,23,0.72)' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '18px 20px', borderBottom: '1px solid var(--color-border)' }}>
              <div>
                <div style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--color-accent)', letterSpacing: '0.12em' }}>REPORT SUMMARY</div>
                <div style={{ fontSize: 20, letterSpacing: '-0.04em', fontWeight: 700 }}>Class operations brief</div>
              </div>
              <button onClick={() => setReportOpen(false)} style={{ width: 32, height: 32, borderRadius: 8, border: 'none', cursor: 'pointer', backgroundColor: 'var(--color-surface-2)', color: 'var(--color-muted)', fontSize: 16 }}>✕</button>
            </div>

            <div style={{ padding: 20, display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 12 }}>
              {[
                { label: 'Attendance', value: '86%', tone: 'var(--color-accent)' },
                { label: 'Present', value: '42', tone: 'var(--color-purple)' },
                { label: 'Late', value: '7', tone: 'var(--color-amber)' },
                { label: 'Pending', value: '11', tone: 'var(--color-red)' },
              ].map(item => (
                <div key={item.label} style={{ borderRadius: 14, padding: 14, border: '1px solid var(--color-border)', background: theme === 'light' ? 'linear-gradient(180deg, rgba(255,255,255,0.96), rgba(240,245,255,0.92))' : 'linear-gradient(180deg, rgba(17,24,39,0.82), rgba(10,14,23,0.7))' }}>
                  <div style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--color-muted)', letterSpacing: '0.08em', marginBottom: 10 }}>{item.label.toUpperCase()}</div>
                  <div style={{ fontSize: 24, fontWeight: 700, letterSpacing: '-0.05em', color: item.tone }}>{item.value}</div>
                </div>
              ))}
            </div>

            <div style={{ padding: '0 20px 20px', display: 'grid', gridTemplateColumns: '1.1fr 0.9fr', gap: 16 }}>
              <div style={{ borderRadius: 14, border: '1px solid var(--color-border)', background: theme === 'light' ? 'linear-gradient(180deg, rgba(255,255,255,0.96), rgba(240,245,255,0.92))' : 'rgba(15, 23, 42, 0.72)', padding: 16 }}>
                <div style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--color-muted)', letterSpacing: '0.08em', marginBottom: 10 }}>KEY NOTES</div>
                <ul style={{ margin: 0, paddingLeft: 18, color: theme === 'light' ? '#334155' : 'var(--color-subtle)', lineHeight: 1.8, fontSize: 13 }}>
                  <li>Attendance coverage remains strong with a consistent late-arrival pattern.</li>
                  <li>QR rotation continues to maintain integrity and scan stability.</li>
                  <li>Most students checked in within the first 15 minutes of the session.</li>
                </ul>
              </div>

              <div style={{ borderRadius: 14, border: '1px solid var(--color-border)', background: theme === 'light' ? 'linear-gradient(180deg, rgba(255,255,255,0.96), rgba(240,245,255,0.92))' : 'rgba(15, 23, 42, 0.72)', padding: 16 }}>
                <div style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--color-muted)', letterSpacing: '0.08em', marginBottom: 10 }}>SESSION SNAPSHOT</div>
                <div style={{ display: 'grid', gap: 8 }}>
                  {[
                    ['Course', 'CS 4821'],
                    ['Room', 'Hall B-204'],
                    ['Instructor', 'Dr. Elena Vasquez'],
                    ['Window', 'Live'],
                  ].map(([label, value]) => (
                    <div key={label} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, borderBottom: '1px solid rgba(148,163,184,0.08)', paddingBottom: 6 }}>
                      <span style={{ color: 'var(--color-muted)', fontSize: 12 }}>{label}</span>
                      <span style={{ color: theme === 'light' ? '#0f172a' : 'var(--color-text)', fontSize: 12, fontWeight: 600 }}>{value}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {!isLoggedIn ? (
        <LoginScreen
          role={role}
          theme={theme}
          setRole={setRole}
          username={loginUsername}
          setUsername={setLoginUsername}
          password={loginPassword}
          setPassword={setLoginPassword}
          error={loginError}
          isLoading={isLoading}
          onLogin={handleLogin}
          otpRequired={Boolean(otpChallenge)}
          otpKind={otpChallenge?.kind || null}
          otpCode={devOtpCode}
          otpHint={otpHint}
          onVerifyOtp={handleVerifyOtp}
          onResendOtp={handleResendOtp}
          onRegister={handleRegister}
        />
      ) : !hasRouteAccess ? (
        <UnauthorizedScreen onBack={() => {
          const destination = role === 'teacher' ? '/teacher/dashboard' : role === 'authority' ? '/admin/dashboard' : role === 'deptHead' ? '/dept-head/dashboard' : '/student/dashboard'
          setView(role === 'teacher' ? 'dashboard' : role === 'authority' || role === 'deptHead' ? 'admin' : 'student')
          navigate(destination)
        }} />
      ) : role === 'deptHead' && ['admin', 'dashboard'].includes(routeView) ? (
        <DeptHeadApprovalPanel theme={theme} token={deptHeadToken} />
      ) : role === 'authority' ? (
        <AuthorityUsersPanel theme={theme} token={authorityToken} />
      ) : routeView === 'dashboard' ? (
        <>
          {role === 'teacher' && <TeacherProfileEditor theme={theme} designation={teacherDesignation} displayName={authenticatedTeacherName} profilePhotoUrl={teacherProfilePhotoUrl} onPhotoChange={updateTeacherProfilePhoto} onSave={updateTeacherDesignation} />}
          {role === 'teacher' && <TeacherStudentsPanel theme={theme} token={teacherToken} />}
          <Dashboard toggles={opsToggles} onToggle={handleOpsToggle} theme={theme} emitToast={emitToast} soundEnabled={soundEnabled} sessions={courseCatalog} onSessionsChange={setCourseCatalog} enrolledStudents={[studentProfile]} instructorName={loggedInTeacherName} canApproveCourseRequests={role === 'teacher'} problemRequests={problemRequests} enrollmentRequests={enrollmentRequests} onReviewEnrollment={handleReviewEnrollment} onRemoveEnrolledStudent={handleRemoveEnrolledStudent} onSessionStateChange={handleSessionStateChange} />
        </>
      ) : routeView === 'student' ? (
        <StudentDashboard theme={theme} profile={studentProfile} onProfilePhotoChange={handleStudentProfilePhotoChange} sessions={courseCatalog} activeSessionIds={activeSessionIds} enrollmentRequests={enrollmentRequests.filter(request => request.studentId === studentProfile.studentId)} onRequestEnrollment={handleStudentEnroll} onSubmitProblem={handleSubmitProblem} onOpenScanner={() => handleNavClick('scanner')} isVerified={studentVerified} />
      ) : routeView === 'admin' ? (
        <Dashboard toggles={opsToggles} onToggle={handleOpsToggle} theme={theme} emitToast={emitToast} soundEnabled={soundEnabled} sessions={courseCatalog} onSessionsChange={setCourseCatalog} enrolledStudents={[studentProfile]} problemRequests={problemRequests} enrollmentRequests={enrollmentRequests} onReviewEnrollment={handleReviewEnrollment} onRemoveEnrolledStudent={handleRemoveEnrolledStudent} onSessionStateChange={handleSessionStateChange} />
      ) : routeView === 'assistant' && role === 'student' ? (
        <UniversityAssistant theme={theme} token={studentToken} />
      ) : routeView === 'srs' ? (
        <SRS />
      ) : routeView === 'scanner' ? (
        <div style={{ padding: 12 }}>
          <MobileScanner theme={theme} onScan={async (token) => {
            if (!studentVerified) {
              setScanToast('Profile verification is required before attendance. Submit your correct MU ID and academic details for approval.')
              setTimeout(() => setScanToast(null), 3500)
              return
            }
            if (!studentProfile.enrolledCourses.length) {
              setScanToast('Teacher approval is required before you can mark attendance.')
              setTimeout(() => setScanToast(null), 3500)
              return
            }
            const student = {
              username: studentProfile.username,
              name: studentProfile.name,
              studentId: studentProfile.studentId,
              email: studentProfile.email,
            }
            const tokenParts = token.split('-')
            const qrCourseKey = tokenParts.at(-4)
            const enrolledCourseKeys = studentProfile.enrolledCourses.map(course => hashTokenPayload(course.trim().toUpperCase()))
            if (studentProfile.enrolledCourses.length > 0 && (!qrCourseKey || !enrolledCourseKeys.includes(qrCourseKey))) {
              setScanToast('This QR belongs to a course you are not enrolled in.')
              setTimeout(() => setScanToast(null), 2500)
              return
            }
            const res = await submitCheckin(token, student)
            if (res.ok) {
              playTone('success', soundEnabled)
              setScanToast(res.queued ? 'Queued offline scan — will sync when online' : 'Checked in — ' + token)
              setTimeout(() => setScanToast(null), 2500)
            } else {
              playTone('warning', soundEnabled)
              setScanToast(res.error || 'Check-in failed')
              setTimeout(() => setScanToast(null), 2500)
            }
          }} />
        </div>
      ) : (
        <CheckinsPage
          studentId={role === 'student' ? studentProfile.studentId : undefined}
          teacherName={role === 'teacher' ? loggedInTeacherName : undefined}
          courses={role === 'teacher' ? courseCatalog.filter(session => session.instructor === loggedInTeacherName) : undefined}
        />
      )}
    </div>
  )
}
