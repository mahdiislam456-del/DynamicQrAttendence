const express = require('express')
const cors = require('cors')
const fs = require('fs')
const path = require('path')
const bcrypt = require('bcryptjs')
const jwt = require('jsonwebtoken')
const mongoose = require('mongoose')
const nodemailer = require('nodemailer')
const crypto = require('crypto')
const { MU_DEPARTMENTS, MU_TERMS, MU_STUDENT_ID_PATTERN, getCurrentMUTerm, isWithinMUCampus } = require('./muConfig')
require('dotenv').config({ path: path.join(__dirname, '.env') })
const app = express()
app.disable('x-powered-by')
app.use(cors({ origin: process.env.CLIENT_ORIGIN || true }))
app.use(express.json({ limit: '10mb' }))
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('X-Frame-Options', 'DENY')
  res.setHeader('Referrer-Policy', 'no-referrer')
  res.setHeader('Permissions-Policy', 'camera=(self), geolocation=(self), microphone=()')
  next()
})

const JWT_SECRET = process.env.JWT_SECRET || 'development-only-change-this-secret'
const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/dynamic_qr_attendance'
const OCR_SERVICE_URL = typeof process.env.OCR_SERVICE_URL === 'string' && process.env.OCR_SERVICE_URL.trim()
  ? process.env.OCR_SERVICE_URL.trim().replace(/\/+$/, '')
  : null
const AUTHORIZED_ADMIN_EMAILS = new Set((process.env.AUTHORIZED_ADMIN_EMAILS || '').split(',').map(email => email.trim().toLowerCase()).filter(Boolean))
const AUTHORITY_EMAIL_PATTERN = /^metrouni\.edu\.bd[1-9]\d*@gmail\.com$/i
const HOD_EMAIL_PATTERN = /^hod\.dept\.metrouni\.bd[1-9]\d*@gmail\.com$/i
const ROLES = new Set(['student', 'teacher', 'deptHead', 'admin'])
const authRateLimit = new Map()
const AUTH_WINDOW_MS = 15 * 60 * 1000
const AUTH_MAX_REQUESTS = 10
const registrationOtps = new Map()
const authorityLoginOtps = new Map()
const demoUsers = new Map()
const deptHeadDecisionHistory = []
const redeemedQrTokens = new Map()
const roomLocks = new Map()
const ROOM_LOCK_MAX_AGE_MS = 6 * 60 * 60 * 1000
const smtpConfigured = Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS)
const mailer = smtpConfigured ? nodemailer.createTransport({
  host: process.env.SMTP_HOST,
  port: Number(process.env.SMTP_PORT || 587),
  secure: process.env.SMTP_SECURE === 'true',
  auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
}) : null

function otpHash(code) {
  return crypto.createHash('sha256').update(`${code}:${JWT_SECRET}`).digest('hex')
}

function makeOtp() {
  return String(crypto.randomInt(0, 1000000)).padStart(6, '0')
}

function getOtpDeliveryResult(mailerOrOptions, fallbackCode) {
  const options = mailerOrOptions && typeof mailerOrOptions === 'object' && 'mailer' in mailerOrOptions
    ? mailerOrOptions
    : { mailer: mailerOrOptions, code: fallbackCode }
  const code = typeof options.code === 'string' ? options.code : fallbackCode

  return options.mailer
    ? { ok: true, message: 'Verification code sent to your email.' }
    : {
        ok: true,
        devCode: code,
        message: 'Email service is not configured in development mode; use the development registration code shown below.',
      }
}

function authLimiter(req, res, next) {
  const key = req.ip || req.socket.remoteAddress || 'unknown'
  const now = Date.now()
  const current = authRateLimit.get(key)
  if (!current || now - current.startedAt >= AUTH_WINDOW_MS) {
    authRateLimit.set(key, { startedAt: now, count: 1 })
    return next()
  }
  if (current.count >= AUTH_MAX_REQUESTS) {
    const retryAfter = Math.ceil((AUTH_WINDOW_MS - (now - current.startedAt)) / 1000)
    res.setHeader('Retry-After', String(retryAfter))
    return res.status(429).json({ error: 'Too many authentication attempts. Try again later.' })
  }
  current.count += 1
  return next()
}

function validPassword(password) {
  return typeof password === 'string' && password.length >= 10 && password.length <= 128 &&
    /[A-Z]/.test(password) && /[a-z]/.test(password) && /[0-9]/.test(password) && /[^A-Za-z0-9]/.test(password)
}

function validEmail(email) {
  return typeof email === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
}

function validStaffId(value) {
  return typeof value === 'string' && /^MU-[A-Z0-9]+(?:-[A-Z0-9]+)*$/i.test(value.trim()) && value.trim().length <= 64
}

function validImageDataUrl(value) {
  return typeof value === 'string' && /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(value) && value.length <= 7 * 1024 * 1024
}

function getImageDimensions(buffer) {
  if (buffer.length >= 24 && buffer.toString('ascii', 1, 4) === 'PNG' && buffer[12] === 0x49 && buffer[13] === 0x48 && buffer[14] === 0x44 && buffer[15] === 0x52) {
    return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) }
  }
  if (buffer.length >= 12 && buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') {
    if (buffer.toString('ascii', 12, 16) === 'VP8X') return { width: 1 + buffer.readUIntLE(24, 3), height: 1 + buffer.readUIntLE(27, 3) }
    if (buffer.toString('ascii', 12, 16) === 'VP8 ' && buffer.length >= 30) return { width: buffer.readUIntLE(26, 2) & 0x3fff, height: buffer.readUIntLE(28, 2) & 0x3fff }
  }
  if (buffer[0] === 0xff && buffer[1] === 0xd8) {
    for (let offset = 2; offset + 9 < buffer.length;) {
      if (buffer[offset] !== 0xff) { offset++; continue }
      while (offset < buffer.length && buffer[offset] === 0xff) offset++
      const marker = buffer[offset++]
      if (marker >= 0xc0 && marker <= 0xc3 || marker >= 0xc5 && marker <= 0xc7 || marker >= 0xc9 && marker <= 0xcb || marker >= 0xcd && marker <= 0xcf) {
        return { height: buffer.readUInt16BE(offset + 3), width: buffer.readUInt16BE(offset + 5) }
      }
      if (offset >= buffer.length) break
      const length = buffer.readUInt16BE(offset)
      if (!length) break
      offset += length
    }
  }
  return null
}

function isPortraitIdCardImage(buffer) {
  const dimensions = getImageDimensions(buffer)
  if (!dimensions || !dimensions.width || !dimensions.height) return false
  const ratio = dimensions.width / dimensions.height
  return ratio >= 0.55 && ratio <= 0.75 && dimensions.width >= 240 && dimensions.height >= 360
}

async function verifyStudentIdCard({ department, studentId, imageDataUrl }) {
  const match = /^data:image\/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(imageDataUrl || '')
  if (!match) return { ok: false, status: 400, message: 'A valid MU student ID card image is required.' }

  const imageBuffer = Buffer.from(match[2], 'base64')
  if (!imageBuffer.length || imageBuffer.length > 5 * 1024 * 1024) {
    return { ok: false, status: 413, message: 'ID card image must be smaller than 5 MB.' }
  }
  if (!process.env.OCR_SERVICE_URL) {
    return { ok: true, demoVerification: true }
  }
  const imageType = match[1] === 'jpg' ? 'image/jpeg' : `image/${match[1]}`
  const form = new FormData()
  form.append('selected_dept', department)
  form.append('student_id', studentId)
  form.append('id_card', new Blob([imageBuffer], { type: imageType }), `student-id-card.${match[1]}`)

  try {
    const response = await fetch(`${OCR_SERVICE_URL}/verify-student-id`, {
      method: 'POST',
      body: form,
      signal: AbortSignal.timeout(15000),
    })
    const result = await response.json().catch(() => ({}))
    if (!response.ok || result.status !== 'SUCCESS') {
      return {
        ok: false,
        status: response.status >= 500 ? 503 : 400,
        message: result.detail || result.message || `The ID card could not be verified for student ID ${studentId}.`,
      }
    }
    return { ok: true }
  } catch (error) {
    console.error('Student ID card OCR request failed:', error.message)
    return { ok: false, status: 503, message: 'Student ID card verification service is unavailable.' }
  }
}

async function verifyStaffIdCard({ department, userId, imageDataUrl }) {
  const match = /^data:image\/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(imageDataUrl || '')
  if (!match) return { ok: false, status: 400, message: 'A valid physical ID card image is required.' }

  const imageBuffer = Buffer.from(match[2], 'base64')
  if (!imageBuffer.length || imageBuffer.length > 5 * 1024 * 1024) {
    return { ok: false, status: 413, message: 'ID card image must be smaller than 5 MB.' }
  }
  const imageType = match[1] === 'jpg' ? 'image/jpeg' : `image/${match[1]}`
  if (!isPortraitIdCardImage(imageBuffer)) {
    return { ok: false, status: 400, message: 'Upload a clear portrait photo of the Metropolitan University physical teacher or staff ID card. Landscape photos and unrelated images are not allowed.' }
  }
  if (!OCR_SERVICE_URL) {
    return { ok: true, demoVerification: true }
  }
  const form = new FormData()
  form.append('selected_dept', department)
  if (typeof userId === 'string' && userId.trim()) form.append('staff_id', userId.trim())
  form.append('id_card', new Blob([imageBuffer], { type: imageType }), `department-head-id-card.${match[1]}`)

  try {
    const response = await fetch(`${OCR_SERVICE_URL}/verify-staff-id`, {
      method: 'POST',
      body: form,
      signal: AbortSignal.timeout(15000),
    })
    const result = await response.json().catch(() => ({}))
    if (!response.ok || result.status !== 'SUCCESS') {
      return {
        ok: false,
        status: response.status >= 500 ? 503 : 400,
        message: result.detail || result.message || 'ID card verification failed.',
      }
    }
    return { ok: true }
  } catch (error) {
    console.error('Department Head ID card OCR request failed:', error)
    return { ok: false, status: 503, message: 'ID card verification service is unavailable.' }
  }
}

function hashTokenPayload(value) {
  let hash = 2166136261
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return (hash >>> 0).toString(36).toUpperCase().padStart(8, '0')
}

function isCurrentQrToken(token, now = Date.now()) {
  const parts = typeof token === 'string' ? token.split('-') : []
  if (parts[0] !== 'QR' || parts.length < 7) return false
  const signature = parts.at(-1)
  const slotText = parts.at(-2)
  const rotationText = parts.at(-3)
  const courseKey = parts.at(-4)
  const teacherKey = parts.at(-5)
  const sessionId = parts.slice(1, -5).join('-')
  const slot = Number(slotText)
  const rotation = Number(rotationText)
  if (!sessionId || !teacherKey || !courseKey || !Number.isFinite(slot) || !Number.isFinite(rotation)) return false
  if (Math.floor(now / 5000) !== slot) return false
  const expected = hashTokenPayload(`${sessionId}|${teacherKey}|${courseKey}|${rotation}|${slot}|campus-qr-v1`)
  return signature === expected
}

function redeemQrToken(token, studentKey, now = Date.now()) {
  for (const [key, expiresAt] of redeemedQrTokens) {
    if (expiresAt <= now) redeemedQrTokens.delete(key)
  }
  const redemptionKey = `${token}:${studentKey || 'unknown-student'}`
  if (redeemedQrTokens.has(redemptionKey)) return false
  redeemedQrTokens.set(redemptionKey, now + 15000)
  return true
}

const userSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  username: { type: String, required: true, unique: true, trim: true },
  userId: { type: String, trim: true, lowercase: true, unique: true, sparse: true },
  passwordHash: { type: String, required: true },
  role: { type: String, enum: ['student', 'teacher', 'deptHead', 'admin'], required: true },
  studentId: { type: String, trim: true, match: [MU_STUDENT_ID_PATTERN, 'Please enter a valid 9-digit MU Student ID (e.g. 123-456-789)'] },
  department: { type: String, enum: MU_DEPARTMENTS },
  term: { type: String, enum: MU_TERMS, default: 'Autumn' },
  year: { type: Number, default: 2026 },
  batch: { type: String, trim: true },
  designation: { type: String, trim: true },
  isApproved: { type: Boolean, default: function () { return this.role !== 'teacher' } },
  approvalStatus: { type: String, enum: ['pending', 'approved', 'rejected'], default: function () { return this.role === 'teacher' ? 'pending' : 'approved' } },
  approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  profilePhotoUrl: { type: String, default: null },
  muIdCardUrl: { type: String, default: null },
  isVerified: { type: Boolean, default: false },
  verificationStatus: { type: String, enum: ['unsubmitted', 'pending', 'approved', 'rejected'], default: 'unsubmitted' },
}, { timestamps: true })

const User = mongoose.model('User', userSchema)

const teacherDecisionSchema = new mongoose.Schema({
  hodId: { type: String, required: true, index: true },
  hodEmail: { type: String, default: null },
  department: { type: String, required: true, enum: MU_DEPARTMENTS },
  teacherId: { type: String, required: true },
  teacherName: { type: String, required: true },
  teacherEmail: { type: String, required: true },
  teacherUsername: { type: String, required: true },
  teacherUserId: { type: String, default: null },
  designation: { type: String, default: null },
  decision: { type: String, enum: ['approved', 'rejected'], required: true },
  decidedAt: { type: Date, default: Date.now },
}, { timestamps: false })
teacherDecisionSchema.index({ hodId: 1, decidedAt: -1 })
const TeacherDecision = mongoose.model('TeacherDecision', teacherDecisionSchema)

const courseSchema = new mongoose.Schema({
  course: { type: String, required: true, trim: true },
  courseCode: { type: String, required: true, trim: true, uppercase: true },
  title: { type: String, required: true, trim: true },
  department: { type: String, required: true, enum: MU_DEPARTMENTS },
  section: { type: String, enum: ['A', 'B', 'C', 'D'], default: 'A' },
  instructor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  joinCode: { type: String, required: true, uppercase: true, trim: true, unique: true },
  room: { type: String, required: true, trim: true },
  totalEnrolled: { type: Number, required: true, min: 1 },
}, { timestamps: true })

const Course = mongoose.model('Course', courseSchema)

const enrollmentSchema = new mongoose.Schema({
  student: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  course: { type: mongoose.Schema.Types.ObjectId, ref: 'Course', required: true },
  isCrossDept: { type: Boolean, default: false },
  status: { type: String, enum: ['pending', 'approved', 'rejected'], default: 'pending' },
  requestedAt: { type: Date, default: Date.now },
}, { timestamps: true })
enrollmentSchema.index({ student: 1, course: 1 }, { unique: true })
const Enrollment = mongoose.model('Enrollment', enrollmentSchema)

mongoose.connect(MONGODB_URI, { serverSelectionTimeoutMS: 3000 })
  .then(() => console.log('MongoDB connected.'))
  .catch(error => console.error('MongoDB connection unavailable:', error.message))

async function requireDatabase() {
  if (mongoose.connection.readyState === 1) return true

  try {
    await mongoose.connect(MONGODB_URI, { serverSelectionTimeoutMS: 3000 })
    return mongoose.connection.readyState === 1
  } catch (error) {
    console.warn('MongoDB unavailable; continuing in local demo mode.')
    return false
  }
}

function makeDemoUserRecord({ name, email, username, userId, passwordHash, role, studentId, department, term, year, batch, designation, isApproved, approvalStatus, approvedBy, isVerified, verificationStatus, muIdCardUrl }) {
  return {
    _id: `demo-${username}`,
    id: `demo-${username}`,
    name,
    email,
    username,
    userId: userId || (role === 'deptHead' ? username : null),
    passwordHash,
    role,
    studentId: studentId || null,
    department: department || null,
    term: term || 'Autumn',
    year: year || 2026,
    batch: batch || null,
    designation: designation || null,
    isApproved: role === 'teacher' ? Boolean(isApproved) : role === 'deptHead' ? isApproved !== false : true,
    approvalStatus: approvalStatus || (role === 'teacher' ? 'pending' : 'approved'),
    approvedBy: approvedBy || null,
    isVerified: Boolean(isVerified),
    verificationStatus: verificationStatus || 'unsubmitted',
    muIdCardUrl: muIdCardUrl || null,
    createdAt: new Date().toISOString(),
  }
}

if (process.env.NODE_ENV !== 'production') {
  const authorityUsername = process.env.DEMO_AUTHORITY_USERNAME || 'authority'
  const authorityPassword = process.env.DEMO_AUTHORITY_PASSWORD || 'authority123'
  demoUsers.set(authorityUsername, makeDemoUserRecord({
    name: 'Demo Authority',
    email: process.env.DEMO_AUTHORITY_EMAIL || 'metrouni.edu.bd1@gmail.com',
    username: authorityUsername,
    passwordHash: bcrypt.hashSync(authorityPassword, 12),
    role: 'admin',
    isApproved: true,
    approvalStatus: 'approved',
    isVerified: true,
    verificationStatus: 'approved',
  }))

  const studentUsername = process.env.DEMO_STUDENT_USERNAME || 'student'
  const studentPassword = process.env.DEMO_STUDENT_PASSWORD || 'student123'
  demoUsers.set(studentUsername, makeDemoUserRecord({
    name: 'Demo Student',
    email: process.env.DEMO_STUDENT_EMAIL || 'student@metrouni.edu.bd',
    username: studentUsername,
    userId: '123-456-789',
    passwordHash: bcrypt.hashSync(studentPassword, 12),
    role: 'student',
    studentId: '123-456-789',
    department: 'CSE',
    term: 'Autumn',
    year: 2026,
    batch: 'CSE-58',
    isApproved: true,
    approvalStatus: 'approved',
    isVerified: true,
    verificationStatus: 'approved',
  }))

  const teacherUsername = process.env.DEMO_TEACHER_USERNAME || 'teacher'
  const teacherPassword = process.env.DEMO_TEACHER_PASSWORD || 'teacher123'
  demoUsers.set(teacherUsername, makeDemoUserRecord({
    name: 'Dr. Elena Vasquez',
    email: process.env.DEMO_TEACHER_EMAIL || 'demo.teacher@metrouni.edu.bd',
    username: teacherUsername,
    userId: 'MU-DEMO-TEACHER',
    passwordHash: bcrypt.hashSync(teacherPassword, 12),
    role: 'teacher',
    department: 'CSE',
    designation: 'Assistant Professor',
    isApproved: true,
    approvalStatus: 'approved',
    isVerified: true,
    verificationStatus: 'approved',
  }))

  const username = process.env.DEMO_HOD_USERNAME || 'hod.demo'
  const password = process.env.DEMO_HOD_PASSWORD || 'DemoHOD123!'
  demoUsers.set(username, makeDemoUserRecord({
    name: 'Demo Head of Department',
    email: 'hod.dept.metrouni.bd1@gmail.com',
    username,
    userId: 'demo-hod-cse',
    passwordHash: bcrypt.hashSync(password, 12),
    role: 'deptHead',
    department: 'CSE',
    isApproved: true,
    approvalStatus: 'approved',
    isVerified: true,
    verificationStatus: 'approved',
  }))
}

function createAuthToken(user) {
  return jwt.sign(
    { userId: user._id.toString(), role: user.role, department: user.department || null },
    JWT_SECRET,
    { expiresIn: '1d' },
  )
}

function publicUser(user) {
  return {
    id: user._id,
    name: user.name,
    email: user.email,
    username: user.username,
    userId: user.userId || null,
    role: user.role,
    studentId: user.studentId || null,
    department: user.department || null,
    term: user.term || 'Autumn',
    year: user.year || 2026,
    batch: user.batch || null,
    designation: user.designation || null,
    isApproved: ['teacher', 'deptHead'].includes(user.role) ? user.isApproved === true : true,
    approvalStatus: user.approvalStatus || (user.isApproved === true ? 'approved' : 'pending'),
    approvedBy: user.approvedBy || null,
    isVerified: user.isVerified === true,
    verificationStatus: user.verificationStatus || 'unsubmitted',
    profilePhotoUrl: user.profilePhotoUrl || null,
  }
}

function adminManagedUser(user) {
  return {
    id: user._id,
    name: user.name,
    email: user.email,
    username: user.username,
    userId: user.userId || null,
    role: user.role,
    studentId: user.studentId || null,
    department: user.department || null,
    term: user.term || null,
    year: user.year || null,
    batch: user.batch || null,
    designation: user.designation || null,
    isVerified: user.isVerified === true,
    isApproved: user.role === 'teacher' ? user.isApproved === true : true,
    createdAt: user.createdAt || null,
  }
}

function verifyJWT(req, res, next) {
  const header = req.headers.authorization || ''
  const token = header.startsWith('Bearer ') ? header.slice(7) : ''
  if (!token) return res.status(401).json({ error: 'Authorization token required' })

  try {
    req.user = jwt.verify(token, JWT_SECRET)
    req.auth = req.user
    next()
  } catch {
    return res.status(401).json({ error: 'Invalid or expired token' })
  }
}

function verifyRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user || !allowedRoles.includes(req.user.role)) {
      return res.status(403).json({ message: 'Access Denied: Unauthorized Role' })
    }
    next()
  }
}

function getDeptHeadDepartment(user) {
  return user?.role === 'deptHead' && MU_DEPARTMENTS.includes(user.department) ? user.department : null
}

function getPendingTeacherFilter(department) {
  if (!MU_DEPARTMENTS.includes(department)) return null
  return { role: 'teacher', department, isApproved: false, approvalStatus: { $ne: 'rejected' } }
}

function teacherApprovalRequest(user) {
  return {
    id: user._id || user.id,
    name: user.name,
    email: user.email,
    username: user.username,
    userId: user.userId || null,
    department: user.department,
    designation: user.designation || null,
    idCardImage: user.muIdCardUrl || null,
    createdAt: user.createdAt || null,
  }
}

function canApproveTeacherInDepartment(teacher, department) {
  return teacher?.role === 'teacher' && teacher.department === department
}

function teacherDecisionRecord(record) {
  return {
    id: String(record._id || record.id || `${record.teacherId}-${record.decidedAt}`),
    hodId: String(record.hodId),
    hodEmail: record.hodEmail || null,
    department: record.department,
    teacherId: String(record.teacherId),
    teacherName: record.teacherName,
    teacherEmail: record.teacherEmail,
    teacherUsername: record.teacherUsername,
    teacherUserId: record.teacherUserId || null,
    designation: record.designation || null,
    decision: record.decision,
    decidedAt: record.decidedAt || record.createdAt || null,
  }
}

async function recordTeacherDecision(req, teacher, department, decision) {
  const record = {
    hodId: String(req.user.userId),
    hodEmail: req.user.email || null,
    department,
    teacherId: String(teacher._id || teacher.id),
    teacherName: teacher.name,
    teacherEmail: teacher.email,
    teacherUsername: teacher.username,
    teacherUserId: teacher.userId || null,
    designation: teacher.designation || null,
    decision,
    decidedAt: new Date(),
  }
  const dbReady = await requireDatabase()
  if (dbReady) await TeacherDecision.create(record)
  else deptHeadDecisionHistory.push({ id: `decision-${Date.now()}-${Math.random().toString(36).slice(2)}`, ...record })
}

const requireAuth = verifyJWT

app.post('/api/auth/register', authLimiter, async (req, res) => {
  const { name, email, password, role, studentId, userId, muIdCardUrl, department, term = getCurrentMUTerm(), year = new Date().getFullYear(), batch, designation } = req.body || {}
  const username = typeof req.body?.username === 'string' ? req.body.username.trim().toLowerCase() : ''
  const cleanUserId = typeof userId === 'string' ? userId.trim().toLowerCase() : ''
  if (!name || !email || !username || !password || !ROLES.has(role)) {
    return res.status(400).json({ error: 'Name, email, username, password, and a valid role are required' })
  }
  if (role === 'admin' || role === 'deptHead') return res.status(403).json({ error: 'Authority and Department Head accounts must be created by a system administrator.' })
  if (String(name).trim().length < 2 || String(name).trim().length > 100) return res.status(400).json({ error: 'Name must be between 2 and 100 characters' })
  if (!/^[a-z0-9._-]{3,32}$/.test(username) || !validEmail(email)) return res.status(400).json({ error: 'Enter a valid email address' })
  if (role === 'student' && (!studentId || !MU_STUDENT_ID_PATTERN.test(studentId))) return res.status(400).json({ error: 'Use the MU Student ID format 000-000-000' })
  if (role === 'student' && (!MU_DEPARTMENTS.includes(department) || !batch || !MU_TERMS.includes(term))) return res.status(400).json({ error: 'Department, batch, and a valid MU term are required for student accounts' })
  if (role === 'student' && !validImageDataUrl(muIdCardUrl)) return res.status(400).json({ error: 'Upload a valid MU student ID card photo for verification' })
  if (role === 'teacher' && (!MU_DEPARTMENTS.includes(department) || !designation)) return res.status(400).json({ error: 'Select a valid department and provide a designation for teacher accounts' })
  if (!validPassword(password)) return res.status(400).json({ error: 'Password must be 10-128 characters with upper, lower, number, and special character' })

  try {
    const dbReady = await requireDatabase()
    const uniqueChecks = [{ username }, { email: String(email).trim().toLowerCase() }]
    if (role === 'teacher' && cleanUserId) uniqueChecks.push({ userId: cleanUserId })
    if (dbReady) {
      if (await User.exists({ $or: uniqueChecks })) return res.status(409).json({ error: 'Username, email, or ID number is already registered' })
      if (role === 'student') {
        const verification = await verifyStudentIdCard({ department, studentId, imageDataUrl: muIdCardUrl })
        if (!verification.ok) return res.status(verification.status).json({ error: verification.message })
      }
      const passwordHash = await bcrypt.hash(password, 12)
      const user = await User.create({ name, email, username, userId: role === 'teacher' ? cleanUserId : undefined, passwordHash, role, studentId, department, term, year, batch, designation, isApproved: role !== 'teacher', approvalStatus: role === 'teacher' ? 'pending' : 'approved', isVerified: role === 'student' ? false : true, verificationStatus: role === 'student' ? 'pending' : 'approved', muIdCardUrl: role === 'teacher' ? muIdCardUrl : null })
      if (role === 'teacher') return res.status(202).json({ pendingApproval: true, message: 'Teacher registration is awaiting Head of Department approval.', user: publicUser(user) })
      const token = createAuthToken(user)
      return res.status(201).json({ token, user: publicUser(user) })
    }

    const key = username.trim().toLowerCase()
    if (demoUsers.has(key) || [...demoUsers.values()].some(user => user.email === String(email).trim().toLowerCase() || (role === 'teacher' && user.userId === cleanUserId))) return res.status(409).json({ error: 'Username, email, or ID number is already registered' })
    if (role === 'student') {
      const verification = await verifyStudentIdCard({ department, studentId, imageDataUrl: muIdCardUrl })
      if (!verification.ok) return res.status(verification.status).json({ error: verification.message })
    }
    const passwordHash = await bcrypt.hash(password, 12)
    const user = makeDemoUserRecord({ name, email, username: key, userId: role === 'teacher' ? cleanUserId : undefined, passwordHash, role, studentId, department, term, year, batch, designation, isApproved: role !== 'teacher', approvalStatus: role === 'teacher' ? 'pending' : 'approved', isVerified: role !== 'student', verificationStatus: role === 'student' ? 'pending' : 'approved', muIdCardUrl: role === 'teacher' ? muIdCardUrl : null })
    demoUsers.set(key, user)
    if (role === 'teacher') return res.status(202).json({ pendingApproval: true, message: 'Teacher registration is awaiting Head of Department approval.', user: publicUser(user) })
    const token = createAuthToken(user)
    return res.status(201).json({ token, user: publicUser(user) })
  } catch (error) {
    if (error.code === 11000) return res.status(409).json({ error: 'Username or email is already registered' })
    console.error('Registration failed:', error)
    return res.status(503).json({ error: 'Authentication database unavailable' })
  }
})

app.post('/api/auth/register/request-otp', authLimiter, async (req, res) => {
  const { name, email, username, userId, password, role, studentId, department, term = getCurrentMUTerm(), year = new Date().getFullYear(), batch, designation, profilePhotoUrl, muIdCardUrl } = req.body || {}
  const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : ''
  const cleanUsername = typeof username === 'string' ? username.trim().toLowerCase() : ''
  const cleanUserId = typeof userId === 'string' ? userId.trim().toLowerCase() : ''
  if (role === 'admin') return res.status(403).json({ error: 'Authority accounts cannot be created through public registration.' })
  if (!name || !cleanEmail || !cleanUsername || !password || !ROLES.has(role)) return res.status(400).json({ error: 'Complete all required registration fields' })
  if (String(name).trim().length < 2 || String(name).trim().length > 100 || !validEmail(cleanEmail) || !/^[a-z0-9._-]{3,32}$/.test(cleanUsername) || !validPassword(password)) {
    return res.status(400).json({ error: 'Registration details or password do not meet security requirements' })
  }
  if (!validEmail(cleanEmail)) return res.status(400).json({ error: 'Enter a valid email address' })
  if (role === 'deptHead' && !HOD_EMAIL_PATTERN.test(cleanEmail)) return res.status(403).json({ error: 'HOD registration requires a Gmail address such as hod.dept.metrouni.bd1@gmail.com.' })
  if (role !== 'deptHead' && /^hod\.dept\.metrouni\.bd[1-9]\d*@gmail\.com$/i.test(cleanEmail)) return res.status(403).json({ error: 'The hod.dept.metrouni.bd numbered Gmail pattern is reserved for Head of Department accounts.' })
  if (role === 'student' && (!studentId || !MU_STUDENT_ID_PATTERN.test(studentId))) return res.status(400).json({ error: 'Use the MU Student ID format 000-000-000' })
  if (role === 'student' && (!MU_DEPARTMENTS.includes(department) || !batch || !MU_TERMS.includes(term))) return res.status(400).json({ error: 'Department, batch, and a valid MU term are required for student accounts' })
  if (role === 'student' && !validImageDataUrl(muIdCardUrl)) return res.status(400).json({ error: 'Upload a valid MU ID card photo for verification' })
  if (['teacher', 'deptHead'].includes(role) && !MU_DEPARTMENTS.includes(department)) return res.status(400).json({ error: 'Select a valid department' })
  if (role === 'teacher' && !designation) return res.status(400).json({ error: 'Designation is required for teacher accounts' })
  if (role === 'teacher' && !validImageDataUrl(muIdCardUrl)) return res.status(400).json({ error: 'Take or upload a clear teacher photo for HOD approval' })
  try {
    const uniqueChecks = [{ username: cleanUsername }, { email: cleanEmail }]
    if (['teacher', 'deptHead'].includes(role) && cleanUserId) uniqueChecks.push({ userId: cleanUserId })
    const dbReady = await requireDatabase()
    if (dbReady && await User.exists({ $or: uniqueChecks })) return res.status(409).json({ error: 'Username, email, or ID number is already registered' })
    if (!dbReady && [...demoUsers.values()].some(user => user.username === cleanUsername || user.email === cleanEmail || (['teacher', 'deptHead'].includes(role) && user.userId === cleanUserId))) {
      return res.status(409).json({ error: 'Username or email is already registered' })
    }
    const code = makeOtp()
    registrationOtps.set(`${role}:${cleanUsername}`, {
      codeHash: otpHash(code),
      expiresAt: Date.now() + 10 * 60 * 1000,
      attempts: 0,
      payload: { name: String(name).trim(), email: cleanEmail, username: cleanUsername, userId: ['teacher', 'deptHead'].includes(role) ? cleanUserId : undefined, password, role, studentId, department, term, year, batch, designation, profilePhotoUrl, muIdCardUrl },
    })

    const deliveryResult = getOtpDeliveryResult(mailer, code)
    if (!deliveryResult.ok) {
      registrationOtps.delete(`${role}:${cleanUsername}`)
      return res.status(503).json({ error: deliveryResult.error })
    }

    if (deliveryResult.devCode) {
      return res.json({ ok: true, message: deliveryResult.message, devCode: deliveryResult.devCode })
    }

    try {
      await mailer.sendMail({
        from: process.env.SMTP_FROM || process.env.SMTP_USER,
        to: cleanEmail,
        subject: 'Metropolitan University attendance registration code',
        text: `Your registration code is ${code}. It expires in 10 minutes.`,
        html: `<p>Your Metropolitan University attendance registration code is:</p><h2 style="letter-spacing:4px">${code}</h2><p>This code expires in 10 minutes.</p>`,
      })
      return res.json({ ok: true, message: deliveryResult.message })
    } catch (error) {
      registrationOtps.delete(`${role}:${cleanUsername}`)
      console.error('Registration email delivery failed:', error.message)
      return res.status(502).json({ error: 'Unable to send the registration code by email. Check the server SMTP configuration.' })
    }
  } catch (error) {
    console.error('Registration OTP failed:', error)
    return res.status(503).json({ error: 'Unable to send registration code' })
  }
})

app.post('/api/auth/register/verify-otp', authLimiter, async (req, res) => {
  const { username, role, code } = req.body || {}
  const key = `${role}:${typeof username === 'string' ? username.trim().toLowerCase() : ''}`
  const challenge = registrationOtps.get(key)
  if (!challenge || Date.now() > challenge.expiresAt) {
    registrationOtps.delete(key)
    return res.status(400).json({ error: 'Registration code expired. Request a new code.' })
  }
  if (challenge.attempts >= 5) {
    registrationOtps.delete(key)
    return res.status(429).json({ error: 'Too many incorrect codes. Request a new code.' })
  }
  if (typeof code !== 'string' || !/^[0-9]{6}$/.test(code) || !crypto.timingSafeEqual(Buffer.from(otpHash(code)), Buffer.from(challenge.codeHash))) {
    challenge.attempts += 1
    return res.status(400).json({ error: 'Incorrect registration code' })
  }
  try {
    if (challenge.payload.role === 'student') {
      const verification = await verifyStudentIdCard({
        department: challenge.payload.department,
        studentId: challenge.payload.studentId,
        imageDataUrl: challenge.payload.muIdCardUrl,
      })
      if (!verification.ok) return res.status(verification.status).json({ error: verification.message })
    }
    const dbReady = await requireDatabase()
    let user = null
    if (dbReady) {
      const passwordHash = await bcrypt.hash(challenge.payload.password, 12)
      user = await User.create({
        name: challenge.payload.name,
        email: challenge.payload.email,
        username: challenge.payload.username,
        userId: ['teacher', 'deptHead'].includes(challenge.payload.role) ? challenge.payload.userId : undefined,
        passwordHash,
        role: challenge.payload.role,
        studentId: challenge.payload.studentId,
        department: challenge.payload.department,
        term: challenge.payload.term,
        year: challenge.payload.year,
        batch: challenge.payload.batch,
        designation: challenge.payload.designation,
        isApproved: challenge.payload.role !== 'teacher',
        approvalStatus: challenge.payload.role === 'teacher' ? 'pending' : 'approved',
        isVerified: challenge.payload.role === 'student' ? Boolean(challenge.payload.muIdCardUrl) : true,
        verificationStatus: challenge.payload.role === 'student' ? 'approved' : 'approved',
        profilePhotoUrl: challenge.payload.profilePhotoUrl || null,
        muIdCardUrl: ['teacher', 'student'].includes(challenge.payload.role) ? challenge.payload.muIdCardUrl : null,
      })
    } else {
      const passwordHash = await bcrypt.hash(challenge.payload.password, 12)
      user = makeDemoUserRecord({
        name: challenge.payload.name,
        email: challenge.payload.email,
        username: challenge.payload.username,
        userId: ['teacher', 'deptHead'].includes(challenge.payload.role) ? challenge.payload.userId : undefined,
        passwordHash,
        role: challenge.payload.role,
        studentId: challenge.payload.studentId,
        department: challenge.payload.department,
        term: challenge.payload.term,
        year: challenge.payload.year,
        batch: challenge.payload.batch,
        designation: challenge.payload.designation,
        isApproved: challenge.payload.role !== 'teacher',
        approvalStatus: challenge.payload.role === 'teacher' ? 'pending' : 'approved',
        isVerified: challenge.payload.role === 'student' ? Boolean(challenge.payload.muIdCardUrl) : true,
        verificationStatus: 'approved',
        profilePhotoUrl: challenge.payload.profilePhotoUrl || null,
        muIdCardUrl: ['teacher', 'student'].includes(challenge.payload.role) ? challenge.payload.muIdCardUrl : null,
      })
      demoUsers.set(challenge.payload.username, user)
    }
    registrationOtps.delete(key)
    return res.status(201).json({ user: publicUser(user) })
  } catch (error) {
    if (error.code === 11000) return res.status(409).json({ error: 'Username or email is already registered' })
    return res.status(503).json({ error: 'Registration database unavailable' })
  }
})

app.post('/api/auth/register-teacher', authLimiter, async (req, res) => {
  const { name, email, password, department, userId, muIdCardUrl } = req.body || {}
  const cleanName = typeof name === 'string' ? name.trim() : ''
  const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : ''
  const cleanUserId = typeof userId === 'string' ? userId.trim().toLowerCase() : ''
  const username = typeof req.body?.username === 'string'
    ? req.body.username.trim().toLowerCase()
    : cleanEmail.split('@')[0]
  if (cleanName.length < 2 || cleanName.length > 100 || !validEmail(cleanEmail) || !MU_DEPARTMENTS.includes(department)) {
    return res.status(400).json({ error: 'Name, a valid email address, and a valid department are required' })
  }
  if (!/^[a-z0-9._-]{3,32}$/.test(username) || !validPassword(password)) {
    return res.status(400).json({ error: 'Enter a valid username and a password meeting the security requirements' })
  }
  try {
    const dbReady = await requireDatabase()
    if (dbReady && await User.exists({ $or: [{ email: cleanEmail }, { username }, ...(cleanUserId ? [{ userId: cleanUserId }] : [])] })) {
      return res.status(409).json({ message: 'Email, username, or ID number already registered' })
    }
    if (!dbReady && [...demoUsers.values()].some(user => user.email === cleanEmail || user.username === username || (cleanUserId && user.userId === cleanUserId))) {
      return res.status(409).json({ message: 'Email, username, or ID number already registered' })
    }

    const passwordHash = await bcrypt.hash(password, 12)
    const user = dbReady
      ? await User.create({ name: cleanName, email: cleanEmail, username, userId: cleanUserId, passwordHash, role: 'teacher', department, isApproved: false, approvalStatus: 'pending', approvedBy: null, muIdCardUrl })
      : makeDemoUserRecord({ name: cleanName, email: cleanEmail, username, userId: cleanUserId, passwordHash, role: 'teacher', department, isApproved: false, approvalStatus: 'pending', muIdCardUrl })
    if (!dbReady) demoUsers.set(username, user)
    return res.status(201).json({ message: 'Registration submitted. Waiting for Head of Department approval.', user: publicUser(user) })
  } catch (error) {
    if (error.code === 11000) return res.status(409).json({ message: 'Email already registered' })
    console.error('Teacher registration failed:', error)
    return res.status(503).json({ error: 'Teacher registration database unavailable' })
  }
})

app.post('/api/auth/login', authLimiter, async (req, res) => {
  const identifier = typeof req.body?.username === 'string'
    ? req.body.username.trim().toLowerCase()
    : typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : ''
  const { password } = req.body || {}
  if (!identifier || !password) return res.status(400).json({ error: 'Username or email and password are required' })

  try {
    const dbReady = await requireDatabase()
    let user = null

    if (dbReady) {
      user = await User.findOne({ $or: [{ username: identifier }, { email: identifier }] })
    } else {
      user = demoUsers.get(identifier) || [...demoUsers.values()].find(candidate => candidate.email === identifier) || null
    }

    if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
      return res.status(401).json({ error: 'Invalid username or password' })
    }
    if (user.role === 'deptHead' && !HOD_EMAIL_PATTERN.test(String(user.email || '').trim().toLowerCase())) {
      return res.status(403).json({ error: 'HOD sign-in requires a hod.dept.metrouni.bd numbered Gmail address.' })
    }
    if (user.role === 'teacher' && user.isApproved !== true) {
      if (user.approvalStatus === 'rejected') return res.status(403).json({ error: 'Your teacher registration was rejected. Contact your Head of Department.' })
      return res.status(403).json({ error: `Your account is pending approval by the Head of Department (${user.department}).` })
    }
    const token = createAuthToken(user)
    return res.json({ token, user: publicUser(user) })
  } catch (error) {
    console.error('Login failed:', error)
    return res.status(503).json({ error: 'Authentication database unavailable' })
  }
})

app.post('/api/auth/admin/request-otp', authLimiter, async (req, res) => {
  const identifier = typeof req.body?.username === 'string'
    ? req.body.username.trim().toLowerCase()
    : typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : ''
  if (!identifier) return res.status(400).json({ error: 'Authority email is required' })

  try {
    const dbReady = await requireDatabase()
    const user = dbReady
      ? await User.findOne({ $or: [{ username: identifier }, { email: identifier }], role: 'admin' })
      : demoUsers.get(identifier) || [...demoUsers.values()].find(candidate => candidate.email === identifier && candidate.role === 'admin') || null
    if (!user || !AUTHORITY_EMAIL_PATTERN.test(String(user.email).trim().toLowerCase())) {
      return res.status(403).json({ error: 'Sign in requires a numbered Gmail authority email such as metrouni.edu.bd1@gmail.com.' })
    }
    if (AUTHORIZED_ADMIN_EMAILS.size && !AUTHORIZED_ADMIN_EMAILS.has(String(user.email).trim().toLowerCase())) {
      return res.status(403).json({ error: 'This authority email is not authorized.' })
    }

    const code = makeOtp()
    authorityLoginOtps.set(identifier, { codeHash: otpHash(code), email: String(user.email).trim().toLowerCase(), expiresAt: Date.now() + 10 * 60 * 1000, attempts: 0 })
    const deliveryResult = getOtpDeliveryResult(mailer, code)
    if (!deliveryResult.ok) {
      authorityLoginOtps.delete(identifier)
      return res.status(503).json({ error: deliveryResult.error })
    }

    if (deliveryResult.devCode) return res.json({ ok: true, message: deliveryResult.message, devCode: deliveryResult.devCode })
    await mailer.sendMail({
      from: process.env.SMTP_FROM || process.env.SMTP_USER,
      to: user.email,
      subject: 'Metropolitan University authority sign-in code',
      text: `Your authority sign-in code is ${code}. It expires in 10 minutes.`,
      html: `<p>Your Metropolitan University authority sign-in code is:</p><h2 style="letter-spacing:4px">${code}</h2><p>This code expires in 10 minutes.</p>`,
    })
    return res.json({ ok: true, message: deliveryResult.message })
  } catch (error) {
    console.error('Authority OTP request failed:', error.message)
    return res.status(503).json({ error: 'Unable to send the authority sign-in code.' })
  }
})

app.post('/api/auth/admin/verify-otp', authLimiter, async (req, res) => {
  const identifier = typeof req.body?.username === 'string'
    ? req.body.username.trim().toLowerCase()
    : typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : ''
  const { code } = req.body || {}
  const challenge = authorityLoginOtps.get(identifier)
  if (!challenge || Date.now() > challenge.expiresAt) {
    authorityLoginOtps.delete(identifier)
    return res.status(400).json({ error: 'Authority sign-in code expired. Request a new code.' })
  }
  if (challenge.attempts >= 5) {
    authorityLoginOtps.delete(identifier)
    return res.status(429).json({ error: 'Too many incorrect codes. Request a new code.' })
  }
  if (typeof code !== 'string' || !/^[0-9]{6}$/.test(code) || !crypto.timingSafeEqual(Buffer.from(otpHash(code)), Buffer.from(challenge.codeHash))) {
    challenge.attempts += 1
    return res.status(400).json({ error: 'Incorrect authority sign-in code.' })
  }

  try {
    const dbReady = await requireDatabase()
    const user = dbReady
      ? await User.findOne({ $or: [{ username: identifier }, { email: identifier }], role: 'admin' })
      : demoUsers.get(identifier) || [...demoUsers.values()].find(candidate => candidate.email === challenge.email && candidate.role === 'admin') || null
    if (!user || String(user.email).trim().toLowerCase() !== challenge.email) return res.status(403).json({ error: 'Authority account is no longer available.' })
    authorityLoginOtps.delete(identifier)
    return res.json({ token: createAuthToken(user), user: publicUser(user) })
  } catch (error) {
    return res.status(503).json({ error: 'Unable to verify authority sign-in code.' })
  }
})

app.post('/api/auth/admin-login', authLimiter, async (req, res) => {
  const identifier = typeof req.body?.username === 'string'
    ? req.body.username.trim().toLowerCase()
    : typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : ''
  const { password } = req.body || {}
  if (!identifier || !password) return res.status(400).json({ error: 'Authority username or email and password are required' })

  try {
    const dbReady = await requireDatabase()
    const user = dbReady
      ? await User.findOne({ $or: [{ username: identifier }, { email: identifier }] })
      : demoUsers.get(identifier) || [...demoUsers.values()].find(candidate => candidate.email === identifier) || null
    if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
      console.warn(`ADMIN_LOGIN_FAILED identifier=${identifier} reason=invalid-credentials`)
      return res.status(401).json({ error: 'Invalid credentials.' })
    }
    if (user.role !== 'admin') {
      console.warn(`ADMIN_LOGIN_DENIED identifier=${identifier} userId=${user._id} reason=wrong-role`)
      return res.status(403).json({ error: 'Access denied: authority privileges required.' })
    }
    const isDevelopmentDemo = process.env.NODE_ENV !== 'production' && user.username === (process.env.DEMO_AUTHORITY_USERNAME || 'authority')
    if (AUTHORIZED_ADMIN_EMAILS.size && !AUTHORIZED_ADMIN_EMAILS.has(user.email) && !isDevelopmentDemo) {
      console.warn(`ADMIN_LOGIN_DENIED email=${user.email} reason=not-allowlisted`)
      return res.status(403).json({ error: 'Not an authorized authority email.' })
    }
    const token = createAuthToken(user)
    return res.json({ token, role: user.role, user: publicUser(user) })
  } catch (error) {
    console.error('Admin login failed:', error)
    return res.status(503).json({ error: 'Authentication database unavailable' })
  }
})

app.get('/api/admin/users', verifyJWT, verifyRole('admin'), async (req, res) => {
  try {
    const managedRoles = ['student', 'teacher', 'deptHead']
    const dbReady = await requireDatabase()
    const users = dbReady
      ? await User.find({ role: { $in: managedRoles } }).select('-passwordHash -muIdCardUrl -profilePhotoUrl').sort({ createdAt: -1 })
      : [...demoUsers.values()].filter(user => managedRoles.includes(user.role))
    return res.json({ users: users.map(adminManagedUser) })
  } catch (error) {
    console.error('Authority user list failed:', error)
    return res.status(503).json({ error: 'User database unavailable' })
  }
})

app.delete('/api/admin/users/:id', verifyJWT, verifyRole('admin'), async (req, res) => {
  try {
    const managedRoles = ['student', 'teacher', 'deptHead']
    const dbReady = await requireDatabase()
    const user = dbReady
      ? await User.findOneAndDelete({ _id: req.params.id, role: { $in: managedRoles } })
      : [...demoUsers.values()].find(candidate => candidate._id === req.params.id && managedRoles.includes(candidate.role)) || null
    if (!user) return res.status(404).json({ error: 'Managed account not found' })
    if (dbReady) {
      if (user.role === 'student') await Enrollment.deleteMany({ student: user._id })
      if (user.role === 'teacher') {
        const courses = await Course.find({ instructor: user._id }).select('_id')
        await Enrollment.deleteMany({ course: { $in: courses.map(course => course._id) } })
        await Course.deleteMany({ instructor: user._id })
      }
    } else {
      demoUsers.delete(user.username)
    }
    return res.json({ ok: true, deletedId: user._id })
  } catch (error) {
    if (error.name === 'CastError') return res.status(404).json({ error: 'Managed account not found' })
    console.error('Authority account removal failed:', error)
    return res.status(503).json({ error: 'User database unavailable' })
  }
})

const MU_ASSISTANT_REFUSAL = 'I am the Metropolitan University Assistant. I can only assist with information related to Metropolitan University (admissions, courses, departments, campus facilities, and general MU inquiries).'
const MU_ASSISTANT_URL = 'https://metrouni.edu.bd'
let muWebsiteKnowledgeCache = { pages: [], value: '', expiresAt: 0 }

function cleanOfficialPage(html) {
  return html
    .replace(/<script[^>]*>[^]*?<\/script>/gi, ' ')
    .replace(/<style[^>]*>[^]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim()
}

function getOfficialPageLinks(html, currentUrl) {
  const links = []
  const hrefPattern = /href=["']([^"'#]+)["']/gi
  let match
  while ((match = hrefPattern.exec(html)) !== null) {
    try {
      const url = new URL(match[1], currentUrl)
      if (url.hostname === 'metrouni.edu.bd' && !url.pathname.match(/\.(?:jpg|jpeg|png|gif|svg|webp|pdf|doc|docx|xls|xlsx|zip)$/i)) {
        url.hash = ''
        links.push(url.toString())
      }
    } catch {}
  }
  return links
}

async function getMUWebsiteKnowledge() {
  if (muWebsiteKnowledgeCache.pages.length && Date.now() < muWebsiteKnowledgeCache.expiresAt) return muWebsiteKnowledgeCache
  const queue = [MU_ASSISTANT_URL]
  const visited = new Set()
  const pages = []

  while (queue.length && visited.size < 50) {
    const batch = queue.splice(0, 6)
    const fetched = await Promise.all(batch.map(async url => {
      if (visited.has(url)) return null
      visited.add(url)
      try {
        const response = await fetch(url, { signal: AbortSignal.timeout(8000) })
        if (!response.ok || !response.headers.get('content-type')?.includes('text/html')) return null
        const html = await response.text()
        const text = cleanOfficialPage(html)
        return { url, html, text }
      } catch (error) {
        console.warn(`MU official page unavailable (${url}):`, error.message)
        return null
      }
    }))

    for (const page of fetched.filter(Boolean)) {
      pages.push({ url: page.url, text: page.text.slice(0, 16000) })
      for (const link of getOfficialPageLinks(page.html, page.url)) {
        if (!visited.has(link) && !queue.includes(link)) queue.push(link)
      }
      if (pages.length >= 50) break
    }
  }

  const result = {
    pages,
    value: pages.map(page => `SOURCE: ${page.url}\n${page.text}`).join('\n\n').slice(0, 50000),
    expiresAt: Date.now() + 30 * 60 * 1000,
  }
  if (pages.length) muWebsiteKnowledgeCache = result
  return muWebsiteKnowledgeCache.pages.length ? muWebsiteKnowledgeCache : result
}

function isMURelatedQuestion(question) {
  const value = question.toLowerCase()
  const muTerms = ['university', 'metropolitan', 'mu', 'campus', 'admission', 'department', 'school', 'faculty', 'teacher', 'professor', 'lecturer', 'course', 'program', 'tuition', 'fee', 'library', 'hostel', 'transport', 'club', 'bncc', 'event', 'office', 'exam', 'academic', 'registrar', 'bateshwar', 'sylhet', 'cse', 'swe', 'eee', 'bba', 'law', 'english', 'economics', 'jms', 'leadership', 'vice chancellor', 'chairman']
  return muTerms.some(term => value.includes(term)) || /\b(mu|metrouni)\b/i.test(value)
}

async function askMUOpenAI(question, context) {
  const apiKey = process.env.OPENAI_API_KEY
  if (!apiKey) return null
  const model = process.env.OPENAI_MODEL || 'gpt-4o-mini'
  const response = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(30000),
    body: JSON.stringify({
      model,
      temperature: 0.1,
      messages: [
        { role: 'system', content: `You are the official AI Assistant for Metropolitan University (MU), located in Bateshwar, Sylhet, Bangladesh. Answer only Metropolitan University questions. Use the retrieved official context and do not invent fees, contact details, dates, admissions rules, faculty names, programs, or policies. If the official context does not contain an answer, say that you could not verify it from the available official information and direct the student to the university official website or relevant office. If the question is unrelated, respond exactly: ${MU_ASSISTANT_REFUSAL}` },
        { role: 'user', content: `Official MU context:\n${context}\n\nStudent question:\n${question}` },
      ],
    }),
  })
  if (!response.ok) throw new Error(`AI provider returned ${response.status}`)
  const data = await response.json()
  const answer = data?.choices?.[0]?.message?.content?.trim()
  return answer || null
}

app.post('/api/student/university-assistant', verifyJWT, verifyRole('student'), async (req, res) => {
  const question = typeof req.body?.question === 'string' ? req.body.question.trim() : ''
  if (!question) return res.status(400).json({ error: 'Please enter a university question.' })
  if (question.length > 500) return res.status(400).json({ error: 'Please keep your question under 500 characters.' })

  const normalizedQuestion = question.toLowerCase()
  if (!isMURelatedQuestion(question)) {
    return res.json({ answer: MU_ASSISTANT_REFUSAL, sources: ['Metropolitan University assistant policy'] })
  }

  try {
    const dbReady = await requireDatabase()
    const teachers = dbReady
      ? await User.find({ role: 'teacher', isApproved: true, approvalStatus: { $ne: 'rejected' } })
          .select('name email department designation').sort({ department: 1, name: 1 })
      : [...demoUsers.values()].filter(user => user.role === 'teacher' && user.isApproved === true)

    const teacherDirectory = teachers.slice(0, 40).map(teacher =>
      `${teacher.name}${teacher.designation ? ` — ${teacher.designation}` : ''}${teacher.department ? ` — ${teacher.department}` : ''} — ${teacher.email}`,
    ).join('\n')
    const officialKnowledge = await getMUWebsiteKnowledge()
    const questionWords = normalizedQuestion.split(/[^a-z0-9]+/).filter(word => word.length >= 3)
    const relevantPages = officialKnowledge.pages
      .map(page => ({ ...page, score: questionWords.reduce((score, word) => score + (page.text.toLowerCase().includes(word) ? 1 : 0), 0) }))
      .sort((a, b) => b.score - a.score)
      .slice(0, 12)
    const groundedWebsiteContent = relevantPages.map(page => `SOURCE: ${page.url}\n${page.text}`).join('\n\n').slice(0, 30000)
    const localKnowledge = `Official website: ${MU_ASSISTANT_URL}\nCampus: Bateshwar, Sylhet-3104\nSchools: Science & Technology; Business & Economics; Law; Humanities & Social Sciences\nSystem departments/codes: ${MU_DEPARTMENTS.join(', ')}\nApproved teacher directory:\n${teacherDirectory || 'No approved teacher records are available.'}`
    const context = `${localKnowledge}\n\nOfficial website content:\n${groundedWebsiteContent || officialKnowledge.value}`.slice(0, 30000)

    try {
      const aiAnswer = await askMUOpenAI(question, context)
      if (aiAnswer) return res.json({ answer: aiAnswer, sources: [...new Set([...relevantPages.map(page => page.url), MU_ASSISTANT_URL, 'Approved university teacher directory'])] })
    } catch (error) {
      console.warn('MU OpenAI answer failed; using verified fallback:', error.message)
    }

    let answer
    let sources = [MU_ASSISTANT_URL]
    if (/(department|departments|school|schools|program|programs)/.test(normalizedQuestion)) {
      answer = `Metropolitan University has the following schools:\n• School of Science & Technology\n• School of Business & Economics\n• School of Law\n• School of Humanities & Social Sciences\n\nDepartments currently configured in this system: ${MU_DEPARTMENTS.join(', ')}. Program names, admission requirements, and fees should be confirmed on the official university website: https://metrouni.edu.bd`
    } else if (/teacher|faculty|lecturer|professor|instructor/.test(normalizedQuestion)) {
      answer = teacherDirectory
        ? `Approved teacher information:\n${teacherDirectory}`
        : 'No approved teacher directory is currently available. Please confirm the latest faculty information at https://metrouni.edu.bd'
      sources.push('Approved university teacher directory')
    } else if (/campus|facility|facilities|library|lab|hostel|transport|location|address/.test(normalizedQuestion)) {
      answer = 'Metropolitan University is located at Bateshwar, Sylhet-3104. The university website lists permanent campus facilities and current student services, but facility hours and availability can change by semester. For the latest details, visit https://metrouni.edu.bd'
    } else if (/admission|application|tuition|fee|exam/.test(normalizedQuestion)) {
      answer = `I can confirm that admissions, tuition fees, examinations, and application procedures are handled by Metropolitan University. I do not have a verified current fee or deadline in this assistant. Please check the official admissions and notices pages at https://metrouni.edu.bd, or contact the Admissions/Registrar office.`
    } else {
      answer = officialKnowledge.pages.length
        ? `Metropolitan University information is available across ${officialKnowledge.pages.length} pages of the official website. This question needs more specific official information to answer accurately. Please check ${relevantPages[0]?.url || MU_ASSISTANT_URL} or contact the relevant university office.`
        : 'The university assistant could not retrieve enough verified information right now. Please visit https://metrouni.edu.bd or contact the relevant university office.'
    }

    return res.json({ answer, sources })
  } catch (error) {
    console.error('University assistant failed:', error.message)
    return res.status(503).json({ error: 'University assistant information is currently unavailable.' })
  }
})

app.get('/api/teacher/students', verifyJWT, verifyRole('teacher'), async (req, res) => {
  try {
    const dbReady = await requireDatabase()
    const users = dbReady
      ? await User.find({ role: 'student' }).select('name email username studentId department term year batch isVerified createdAt').sort({ name: 1 })
      : [...demoUsers.values()].filter(user => user.role === 'student')
    return res.json({
      students: users.map(user => ({
        id: String(user._id || user.id || user.username),
        name: user.name,
        email: user.email,
        username: user.username,
        userId: user.userId || null,
        role: 'student',
        studentId: user.studentId || null,
        department: user.department || null,
        term: user.term || null,
        year: user.year || null,
        batch: user.batch || null,
        designation: null,
        isVerified: user.isVerified === true,
        isApproved: true,
        createdAt: user.createdAt || null,
      }))
    })
  } catch (error) {
    console.error('Teacher student directory failed:', error)
    return res.status(503).json({ error: 'Student directory unavailable.' })
  }
})

app.get('/api/admin/teacher-approvals', verifyJWT, verifyRole('admin'), async (req, res) => {
  try {
    const dbReady = await requireDatabase()
    if (dbReady) {
      const teachers = await User.find({ role: 'teacher', isApproved: false, approvalStatus: { $ne: 'rejected' } }).select('-passwordHash -muIdCardUrl').sort({ createdAt: 1 })
      return res.json({ teachers })
    }
    const teachers = [...demoUsers.values()].filter(user => user.role === 'teacher' && user.isApproved !== true && user.approvalStatus !== 'rejected')
    return res.json({ teachers: teachers.map(({ passwordHash, ...user }) => user) })
  } catch (error) {
    console.error('Teacher approval list failed:', error)
    return res.status(503).json({ error: 'Teacher approval database unavailable' })
  }
})

app.get('/api/admin/dept-head-approvals', verifyJWT, verifyRole('admin'), async (req, res) => {
  try {
    const dbReady = await requireDatabase()
    if (dbReady) {
      const deptHeads = await User.find({ role: 'deptHead', isApproved: false, approvalStatus: { $ne: 'rejected' } }).select('-passwordHash -muIdCardUrl').sort({ createdAt: 1 })
      return res.json({ deptHeads })
    }
    const deptHeads = [...demoUsers.values()]
      .filter(user => user.role === 'deptHead' && user.isApproved !== true && user.approvalStatus !== 'rejected')
      .map(({ passwordHash, ...user }) => user)
    return res.json({ deptHeads })
  } catch (error) {
    console.error('Department Head approval list failed:', error)
    return res.status(503).json({ error: 'Department Head approval database unavailable' })
  }
})

app.put('/api/admin/dept-head-approvals/:id/approve', verifyJWT, verifyRole('admin'), async (req, res) => {
  try {
    const dbReady = await requireDatabase()
    if (dbReady) {
      const deptHead = await User.findOneAndUpdate(
        { _id: req.params.id, role: 'deptHead', isApproved: false, approvalStatus: { $ne: 'rejected' } },
        { $set: { isApproved: true, approvalStatus: 'approved', approvedBy: req.user.userId } },
        { new: true },
      )
      if (!deptHead) return res.status(404).json({ error: 'Pending Department Head request not found' })
      return res.json({ ok: true, user: publicUser(deptHead) })
    }
    const deptHead = [...demoUsers.values()].find(user => user._id === req.params.id && user.role === 'deptHead' && user.isApproved !== true && user.approvalStatus !== 'rejected')
    if (!deptHead) return res.status(404).json({ error: 'Pending Department Head request not found' })
    deptHead.isApproved = true
    deptHead.approvalStatus = 'approved'
    deptHead.approvedBy = req.user.userId
    return res.json({ ok: true, user: publicUser(deptHead) })
  } catch (error) {
    if (error.name === 'CastError') return res.status(404).json({ error: 'Pending Department Head request not found' })
    console.error('Department Head approval failed:', error)
    return res.status(503).json({ error: 'Department Head approval database unavailable' })
  }
})

app.get('/api/dept-head/pending-requests', verifyJWT, async (req, res) => {
  if (req.user.role !== 'deptHead') {
    return res.status(403).json({ message: 'Access denied. Only Department Heads allowed.' })
  }
  const department = getDeptHeadDepartment(req.user)
  const filter = getPendingTeacherFilter(department)
  if (!filter) return res.status(403).json({ message: 'Department Head account has no valid department assignment.' })

  try {
    const dbReady = await requireDatabase()
    if (dbReady) {
      const pendingRequests = await User.find(filter)
        .select('name email username userId department designation muIdCardUrl createdAt')
        .sort({ createdAt: 1 })
      return res.json({ department, pendingRequests: pendingRequests.map(teacherApprovalRequest) })
    }
    const pendingRequests = [...demoUsers.values()]
      .filter(user => user.role === filter.role && user.department === filter.department && user.isApproved === filter.isApproved && user.approvalStatus !== 'rejected')
      .map(teacherApprovalRequest)
    return res.json({ department, pendingRequests })
  } catch (error) {
    console.error('Department Head request list failed:', error)
    return res.status(503).json({ error: 'Teacher approval database unavailable' })
  }
})

app.put('/api/dept-head/approve-teacher/:teacherId', verifyJWT, async (req, res) => {
  if (req.user.role !== 'deptHead') return res.status(403).json({ message: 'Unauthorized action.' })
  const department = getDeptHeadDepartment(req.user)
  if (!department) return res.status(403).json({ message: 'Department Head account has no valid department assignment.' })

  try {
    const dbReady = await requireDatabase()
    const teacher = dbReady
      ? await User.findOne({ _id: req.params.teacherId, role: 'teacher' })
      : [...demoUsers.values()].find(user => user._id === req.params.teacherId && user.role === 'teacher')
    if (!teacher) return res.status(404).json({ message: 'Teacher request not found.' })
    if (!canApproveTeacherInDepartment(teacher, department)) {
      return res.status(403).json({ message: 'Conflict: You can only approve teachers in your department.' })
    }
    if (teacher.isApproved === true) return res.status(409).json({ message: 'Teacher request has already been approved.' })

    if (dbReady) {
      const approvedTeacher = await User.findOneAndUpdate(
        { _id: teacher._id, role: 'teacher', department, isApproved: false, approvalStatus: { $ne: 'rejected' } },
        { $set: { isApproved: true, approvalStatus: 'approved', approvedBy: req.user.userId } },
        { new: true },
      )
      if (!approvedTeacher) return res.status(409).json({ message: 'Teacher request is no longer pending.' })
      await recordTeacherDecision(req, approvedTeacher, department, 'approved')
      return res.json({ message: `Teacher ${approvedTeacher.name} approved successfully for ${department}.`, user: publicUser(approvedTeacher) })
    }

    teacher.isApproved = true
    teacher.approvalStatus = 'approved'
    teacher.approvedBy = req.user.userId
    await recordTeacherDecision(req, teacher, department, 'approved')
    return res.json({ message: `Teacher ${teacher.name} approved successfully for ${department}.`, user: publicUser(teacher) })
  } catch (error) {
    if (error.name === 'CastError') return res.status(404).json({ message: 'Teacher request not found.' })
    console.error('Department Head teacher approval failed:', error)
    return res.status(503).json({ error: 'Teacher approval database unavailable' })
  }
})

app.put('/api/dept-head/reject-teacher/:teacherId', verifyJWT, async (req, res) => {
  if (req.user.role !== 'deptHead') return res.status(403).json({ message: 'Unauthorized action.' })
  const department = getDeptHeadDepartment(req.user)
  if (!department) return res.status(403).json({ message: 'Department Head account has no valid department assignment.' })

  try {
    const dbReady = await requireDatabase()
    const teacher = dbReady
      ? await User.findOne({ _id: req.params.teacherId, role: 'teacher' })
      : [...demoUsers.values()].find(user => user._id === req.params.teacherId && user.role === 'teacher')
    if (!teacher) return res.status(404).json({ message: 'Teacher request not found.' })
    if (!canApproveTeacherInDepartment(teacher, department)) {
      return res.status(403).json({ message: 'Conflict: You can only reject teachers in your department.' })
    }
    if (teacher.approvalStatus === 'rejected') return res.status(409).json({ message: 'Teacher request has already been rejected.' })
    if (teacher.isApproved === true) return res.status(409).json({ message: 'Teacher request has already been approved.' })

    if (dbReady) {
      const rejectedTeacher = await User.findOneAndUpdate(
        { _id: teacher._id, role: 'teacher', department, isApproved: false, approvalStatus: { $ne: 'rejected' } },
        { $set: { approvalStatus: 'rejected', approvedBy: req.user.userId } },
        { new: true },
      )
      if (!rejectedTeacher) return res.status(409).json({ message: 'Teacher request is no longer pending.' })
      await recordTeacherDecision(req, rejectedTeacher, department, 'rejected')
      return res.json({ message: `Teacher ${rejectedTeacher.name} rejected for ${department}.` })
    }

    teacher.approvalStatus = 'rejected'
    teacher.approvedBy = req.user.userId
    await recordTeacherDecision(req, teacher, department, 'rejected')
    return res.json({ message: `Teacher ${teacher.name} rejected for ${department}.` })
  } catch (error) {
    if (error.name === 'CastError') return res.status(404).json({ message: 'Teacher request not found.' })
    console.error('Department Head teacher rejection failed:', error)
    return res.status(503).json({ error: 'Teacher rejection database unavailable' })
  }
})

app.get('/api/dept-head/decision-history', verifyJWT, async (req, res) => {
  if (req.user.role !== 'deptHead') return res.status(403).json({ message: 'Access denied. Only Department Heads allowed.' })
  const department = getDeptHeadDepartment(req.user)
  if (!department) return res.status(403).json({ message: 'Department Head account has no valid department assignment.' })

  try {
    const dbReady = await requireDatabase()
    const hodId = String(req.user.userId)
    if (dbReady) {
      const history = await TeacherDecision.find({ hodId, department }).sort({ decidedAt: -1 })
      return res.json({ department, history: history.map(teacherDecisionRecord) })
    }
    const history = deptHeadDecisionHistory
      .filter(record => String(record.hodId) === hodId && record.department === department)
      .sort((a, b) => new Date(b.decidedAt) - new Date(a.decidedAt))
      .map(teacherDecisionRecord)
    return res.json({ department, history })
  } catch (error) {
    console.error('Department Head decision history failed:', error)
    return res.status(503).json({ error: 'Teacher decision history unavailable' })
  }
})

app.post('/api/admin/teacher-approvals/:id/approve', verifyJWT, verifyRole('admin'), async (req, res) => {
  try {
    const dbReady = await requireDatabase()
    if (dbReady) {
      const teacher = await User.findOneAndUpdate(
        { _id: req.params.id, role: 'teacher' },
        { $set: { isApproved: true, approvalStatus: 'approved', approvedBy: req.user.userId } },
        { new: true },
      )
      if (!teacher) return res.status(404).json({ error: 'Pending teacher not found' })
      return res.json({ ok: true, user: publicUser(teacher) })
    }
    const teacher = [...demoUsers.values()].find(user => user._id === req.params.id && user.role === 'teacher')
    if (!teacher) return res.status(404).json({ error: 'Pending teacher not found' })
    teacher.isApproved = true
    teacher.approvalStatus = 'approved'
    teacher.approvedBy = req.user.userId
    return res.json({ ok: true, user: publicUser(teacher) })
  } catch (error) {
    console.error('Teacher approval failed:', error)
    return res.status(503).json({ error: 'Teacher approval database unavailable' })
  }
})

app.get('/api/admin/student-verifications', verifyJWT, verifyRole('admin'), async (req, res) => {
  try {
    const dbReady = await requireDatabase()
    if (dbReady) {
      const students = await User.find({ role: 'student', verificationStatus: { $in: ['pending', 'rejected'] } }).select('-passwordHash').sort({ createdAt: 1 })
      return res.json({ students })
    }
    const students = [...demoUsers.values()].filter(user => user.role === 'student' && ['pending', 'rejected'].includes(user.verificationStatus))
    return res.json({ students: students.map(({ passwordHash, ...user }) => user) })
  } catch (error) {
    console.error('Student verification list failed:', error)
    return res.status(503).json({ error: 'Student verification database unavailable' })
  }
})

app.post('/api/admin/student-verifications/:id/approve', verifyJWT, verifyRole('admin'), async (req, res) => {
  try {
    const dbReady = await requireDatabase()
    if (dbReady) {
      const student = await User.findOneAndUpdate(
        { _id: req.params.id, role: 'student', studentId: MU_STUDENT_ID_PATTERN, $or: [{ profilePhotoUrl: { $ne: null } }, { muIdCardUrl: { $ne: null } }] },
        { $set: { isVerified: true, verificationStatus: 'approved' } },
        { new: true },
      )
      if (!student) return res.status(404).json({ error: 'Pending student verification not found' })
      return res.json({ ok: true, user: publicUser(student) })
    }
    const student = [...demoUsers.values()].find(user => user._id === req.params.id && user.role === 'student')
    if (!student) return res.status(404).json({ error: 'Pending student verification not found' })
    student.isVerified = true
    student.verificationStatus = 'approved'
    return res.json({ ok: true, user: publicUser(student) })
  } catch (error) {
    console.error('Student verification approval failed:', error)
    return res.status(503).json({ error: 'Student verification database unavailable' })
  }
})

app.post('/api/admin/student-verifications/:id/reject', verifyJWT, verifyRole('admin'), async (req, res) => {
  try {
    const dbReady = await requireDatabase()
    if (dbReady) {
      const student = await User.findOneAndUpdate(
        { _id: req.params.id, role: 'student' },
        { $set: { isVerified: false, verificationStatus: 'rejected' } },
        { new: true },
      )
      if (!student) return res.status(404).json({ error: 'Student verification record not found' })
      return res.json({ ok: true, user: publicUser(student) })
    }
    const student = [...demoUsers.values()].find(user => user._id === req.params.id && user.role === 'student')
    if (!student) return res.status(404).json({ error: 'Student verification record not found' })
    student.isVerified = false
    student.verificationStatus = 'rejected'
    return res.json({ ok: true, user: publicUser(student) })
  } catch (error) {
    console.error('Student verification rejection failed:', error)
    return res.status(503).json({ error: 'Student verification database unavailable' })
  }
})

app.get('/api/auth/me', requireAuth, async (req, res) => {
  try {
    await requireDatabase()
    const user = await User.findById(req.auth.userId)
    if (!user) return res.status(404).json({ error: 'User not found' })
    return res.json({ user: publicUser(user), tokenRole: req.auth.role })
  } catch (error) {
    console.error('Profile lookup failed:', error)
    return res.status(503).json({ error: 'Authentication database unavailable' })
  }
})

app.post('/api/sessions/create', verifyJWT, verifyRole('teacher', 'admin'), async (req, res) => {
  const { course, courseCode = course, title, department, section = 'A', joinCode, room, totalEnrolled, instructorId } = req.body || {}
  if (!course || !courseCode || !title || !department || !joinCode || !room || !Number.isInteger(Number(totalEnrolled)) || Number(totalEnrolled) < 1) {
    return res.status(400).json({ error: 'Course code, title, department, join code, room, and a positive enrollment limit are required' })
  }

  try {
    await requireDatabase()
    const ownerId = req.user.role === 'teacher' ? req.user.userId : instructorId
    if (!ownerId) return res.status(400).json({ error: 'Instructor ID is required for admin-created courses' })
    const instructor = await User.findOne({ _id: ownerId, role: 'teacher' })
    if (!instructor) return res.status(400).json({ error: 'Instructor must be a valid teacher account' })
    if (!['A', 'B', 'C', 'D'].includes(section)) return res.status(400).json({ error: 'Section must be A, B, C, or D' })
    const session = await Course.create({ course, courseCode, title, department, section, joinCode, room, totalEnrolled: Number(totalEnrolled), instructor: instructor._id })
    return res.status(201).json({ session })
  } catch (error) {
    console.error('Session creation failed:', error)
    return res.status(503).json({ error: 'Course database unavailable' })
  }
})

app.get('/api/room-locks', (req, res) => {
  const room = typeof req.query.room === 'string' ? req.query.room.trim() : ''
  if (!room) return res.status(400).json({ error: 'Room is required' })

  const now = Date.now()
  for (const [key, lock] of roomLocks) {
    if (now - Date.parse(lock.lockedAt) > ROOM_LOCK_MAX_AGE_MS) roomLocks.delete(key)
  }

  return res.json({ roomLock: roomLocks.get(room.toLowerCase()) || null })
})

app.put('/api/room-locks', (req, res) => {
  const { room, sessionId, course, title, teacher, locked } = req.body || {}
  if ([room, sessionId, course, title, teacher].some(value => typeof value !== 'string' || !value.trim() || value.trim().length > 160) || typeof locked !== 'boolean') {
    return res.status(400).json({ error: 'Room, class, teacher, and lock state are required' })
  }

  const normalizedRoom = room.trim().toLowerCase()
  const current = roomLocks.get(normalizedRoom)
  if (locked) {
    if (current && (current.sessionId !== sessionId.trim() || current.teacher !== teacher.trim())) {
      return res.status(409).json({ error: `${current.room} is already reserved for ${current.course} with ${current.teacher}`, roomLock: current })
    }

    const roomLock = {
      room: room.trim(),
      sessionId: sessionId.trim(),
      course: course.trim(),
      title: title.trim(),
      teacher: teacher.trim(),
      lockedAt: current?.lockedAt || new Date().toISOString(),
    }
    roomLocks.set(normalizedRoom, roomLock)
    return res.json({ roomLock })
  }

  if (!current) return res.json({ roomLock: null })
  if (current.sessionId !== sessionId.trim() || current.teacher !== teacher.trim()) {
    return res.status(409).json({ error: `${current.room} is reserved for ${current.course} with ${current.teacher}`, roomLock: current })
  }

  roomLocks.delete(normalizedRoom)
  return res.json({ roomLock: null })
})

app.post('/api/enrollment/request-by-code', verifyJWT, verifyRole('student'), async (req, res) => {
  const secretCode = typeof req.body?.secretCode === 'string' ? req.body.secretCode.trim().toUpperCase() : ''
  if (!secretCode) return res.status(400).json({ message: 'Secret code is required.' })
  try {
    const dbReady = await requireDatabase()
    if (!dbReady) return res.status(503).json({ message: 'Enrollment database unavailable.' })
    const student = await User.findOne({ _id: req.user.userId, role: 'student' })
    if (!student) return res.status(404).json({ message: 'Student not found.' })
    const course = await Course.findOne({ joinCode: secretCode })
    if (!course) return res.status(400).json({ message: 'Invalid secret code. Request denied.' })
    const existingRequest = await Enrollment.findOne({ student: student._id, course: course._id })
    if (existingRequest) return res.status(400).json({ message: `Request status: ${existingRequest.status.toUpperCase()}. You cannot submit again.` })
    const enrollment = await Enrollment.create({ student: student._id, course: course._id, isCrossDept: student.department !== course.department, status: 'pending' })
    return res.status(201).json({ message: 'Secret code verified! Approval request sent to the instructor.', enrollment })
  } catch (error) {
    if (error.code === 11000) return res.status(400).json({ message: 'An enrollment request already exists for this course.' })
    console.error('Enrollment request failed:', error)
    return res.status(503).json({ message: 'Enrollment database unavailable.' })
  }
})

app.get('/api/enrollment/pending', verifyJWT, verifyRole('teacher'), async (req, res) => {
  try {
    await requireDatabase()
    const requests = await Enrollment.find({ status: 'pending' }).populate('student', 'name studentId department').populate({ path: 'course', match: { instructor: req.user.userId }, select: 'course courseCode title department instructor' })
    return res.json({ requests: requests.filter(request => request.course) })
  } catch (error) {
    return res.status(503).json({ message: 'Enrollment database unavailable.' })
  }
})

app.post('/api/enrollment/review', verifyJWT, verifyRole('teacher'), async (req, res) => {
  const { enrollmentId, action } = req.body || {}
  if (!enrollmentId || !['approve', 'reject'].includes(action)) return res.status(400).json({ message: 'Enrollment ID and valid action are required.' })
  try {
    await requireDatabase()
    const enrollment = await Enrollment.findById(enrollmentId).populate('course')
    if (!enrollment) return res.status(404).json({ message: 'Request not found.' })
    if (enrollment.course.instructor.toString() !== req.user.userId) return res.status(403).json({ message: 'Unauthorized action.' })
    enrollment.status = action === 'approve' ? 'approved' : 'rejected'
    await enrollment.save()
    return res.json({ message: `Student enrollment request has been ${enrollment.status}.`, enrollment })
  } catch (error) {
    return res.status(503).json({ message: 'Enrollment database unavailable.' })
  }
})

app.delete('/api/admin/courses/:id', verifyJWT, verifyRole('admin'), async (req, res) => {
  try {
    await requireDatabase()
    const deleted = await Course.findByIdAndDelete(req.params.id)
    if (!deleted) return res.status(404).json({ error: 'Course not found' })
    return res.json({ ok: true, deletedId: deleted._id })
  } catch (error) {
    console.error('Course deletion failed:', error)
    return res.status(503).json({ error: 'Course database unavailable' })
  }
})

const DB_PATH = path.join(__dirname, 'checkins.json')
const MAP_PATH = path.join(__dirname, 'student_map.json')

function readCheckins() {
  try {
    if (!fs.existsSync(DB_PATH)) return []
    return JSON.parse(fs.readFileSync(DB_PATH, 'utf8') || '[]')
  } catch (e) { return [] }
}

function writeCheckins(arr) {
  try { fs.writeFileSync(DB_PATH, JSON.stringify(arr.slice(0, 200), null, 2)) } catch (e) { console.error('failed write', e) }
}

function readMap() {
  try {
    if (!fs.existsSync(MAP_PATH)) return {}
    return JSON.parse(fs.readFileSync(MAP_PATH, 'utf8') || '{}')
  } catch (e) { return {} }
}

app.post('/api/attendance/scan', verifyJWT, verifyRole('student'), async (req, res) => {
  const { token, time, latitude, longitude } = req.body || {}
  if (!token || !time || !isWithinMUCampus(latitude, longitude)) return res.status(403).json({ error: 'Attendance is limited to the Metropolitan University Bateshwar campus.' })

  try {
    const dbReady = await requireDatabase()
    if (dbReady) {
      const student = await User.findById(req.user.userId)
      if (!student || student.role !== 'student' || student.isVerified !== true) return res.status(403).json({ error: 'Student profile verification is required before attendance.' })
    }
  } catch (error) {
    return res.status(503).json({ error: 'Unable to verify student profile' })
  }

  const entry = { token, time, latitude: Number(latitude), longitude: Number(longitude), userId: req.user.userId, role: req.user.role }
  try {
    const arr = readCheckins()
    arr.unshift(entry)
    writeCheckins(arr)
  } catch (error) {
    console.error('Failed to persist protected check-in', error)
    return res.status(503).json({ error: 'Attendance database unavailable' })
  }

  const mapped = readMap()[token] || null
  return res.json({ ok: true, token, time, student: mapped })
})

// Legacy demo endpoint. New clients should use /api/attendance/scan with a student JWT.
app.post('/api/checkin', (req, res) => {
  const { token, time, student, latitude, longitude } = req.body || {}
  if (!isCurrentQrToken(token)) return res.status(400).json({ ok: false, error: 'QR token expired or invalid. Ask the teacher to refresh it.' })
  if (!isWithinMUCampus(latitude, longitude)) return res.status(403).json({ ok: false, error: 'Attendance is limited to the Metropolitan University Bateshwar campus.' })
  const studentKey = typeof student?.studentId === 'string' ? student.studentId.trim().toUpperCase() : ''
  if (!redeemQrToken(token, studentKey)) return res.status(409).json({ ok: false, error: 'This QR code has already been used for this student. Wait for the next code.' })
  console.log('Received checkin:', token, new Date(time).toISOString())
  const entry = { token, time, student: student || null }
  try {
    const arr = readCheckins()
    const tokenParts = typeof token === 'string' ? token.split('-') : []
    const sessionId = tokenParts.length >= 7 ? tokenParts.slice(1, -5).join('-') : ''
    const studentId = typeof student?.studentId === 'string' ? student.studentId.trim().toUpperCase() : ''
    const attendanceDay = new Date(time).toISOString().slice(0, 10)
    const duplicate = studentId && sessionId && arr.some(existing => {
      const existingParts = typeof existing.token === 'string' ? existing.token.split('-') : []
      const existingSessionId = existingParts.length >= 7 ? existingParts.slice(1, -5).join('-') : ''
      const existingStudentId = typeof existing.student?.studentId === 'string' ? existing.student.studentId.trim().toUpperCase() : ''
      return existingStudentId === studentId && existingSessionId === sessionId && new Date(existing.time).toISOString().slice(0, 10) === attendanceDay
    })
    if (duplicate) return res.status(409).json({ ok: false, error: 'Attendance already recorded for this course today.' })
    arr.unshift(entry)
    writeCheckins(arr)
  } catch (err) {
    console.error('Failed to persist checkin', err)
  }

  // Try to map token to a student record
  const map = readMap()
  const mapped = map[token] || null

  res.json({ ok: true, token, time, student: mapped })
})

app.get('/api/checkins', (req, res) => {
  res.json(readCheckins())
})

// Simple status page
app.get('/', (req, res) => {
  res.redirect('/status')
})

app.get('/status', (req, res) => {
  const checkins = readCheckins()
  const map = readMap()
  const rows = checkins.slice(0, 50).map(c => {
    const s = map[c.token]
    return `<tr><td>${new Date(c.time).toLocaleString()}</td><td>${c.token}</td><td>${s ? s.name : ''}</td><td>${s ? s.studentId : ''}</td></tr>`
  }).join('\n')

  res.send(`<html><head><title>Check-ins</title></head><body><h1>Recent Check-ins</h1><table border=1 cellpadding=6 cellspacing=0><thead><tr><th>Time</th><th>Token</th><th>Name</th><th>ID</th></tr></thead><tbody>${rows}</tbody></table></body></html>`)
})

const port = process.env.PORT || 3001
if (require.main === module) {
  app.listen(port, () => console.log(`Check-in mock server listening on http://localhost:${port}`))
}

module.exports = {
  app,
  MU_DEPARTMENTS,
  getDeptHeadDepartment,
  getPendingTeacherFilter,
  canApproveTeacherInDepartment,
  createAuthToken,
  getOtpDeliveryResult,
  isCurrentQrToken,
}
