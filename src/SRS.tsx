import { useState } from 'react'

// ─── Types ───────────────────────────────────────────────────────────────────

type Priority = 'critical' | 'high' | 'medium' | 'low'
type Status = 'defined' | 'in-review' | 'approved'
type ReqType = 'functional' | 'non-functional' | 'constraint'

interface Requirement {
  id: string
  title: string
  priority: Priority
  status: Status
  type: ReqType
  description: string
  steps?: string[]
  acceptance?: string[]
  notes?: string
}

interface Section {
  id: string
  code: string
  label: string
  icon: string
  count: number
}

// ─── Data ────────────────────────────────────────────────────────────────────

const REQUIREMENTS: Requirement[] = [
  // ── Functional ──
  {
    id: 'MU-01',
    type: 'constraint',
    title: 'Metropolitan University Campus Policy',
    priority: 'critical',
    status: 'approved',
    description: 'The system shall apply Metropolitan University-specific identity and location controls for the Bateshwar, Sylhet-3104 campus. Student IDs must use XXX-XXX-XXX, student emails must use @metrouni.edu.bd, and attendance scans must originate within 300 metres of 24.9080 N, 91.9566 E.',
    steps: ['Validate the MU student ID and institutional email before registration.', 'Store term as Spring, Summer, or Autumn with the academic year.', 'Require verified student profiles and browser geolocation during attendance scans.', 'Use Autumn 2026 as the current submission demonstration term.'],
    acceptance: ['Invalid MU IDs and non-institutional emails are rejected.', 'A scan outside the Bateshwar campus radius is rejected by the backend.', 'The SRS and demo workflow identify the controls as tailored to MU campus policy.'],
  },
  {
    id: 'MU-02',
    type: 'constraint',
    title: 'Student Profile Approval',
    priority: 'critical',
    status: 'approved',
    description: 'Student registration is completed by OTP after the student submits a valid student ID, department, batch, term, and either a profile photo or MU ID-card photo. The student can log in immediately after the registration OTP; no Authority/Admin approval is required for account access.',
    acceptance: ['Students cannot complete registration without the required MU details and one verification image.', 'A successful registration OTP creates an active verified student account.', 'Students can scan only with a current QR token and valid campus location.'],
  },
  {
    id: 'FR-01',
    type: 'functional',
    title: 'User Authentication',
    priority: 'critical',
    status: 'approved',
    description:
      'The system shall provide secure, role-based authentication for three actor types: Teacher, Student, and Authority. Teacher and authority accounts can access the full attendance management system, while student accounts are restricted to their own section and personal attendance dashboard.',
    steps: [
      'User navigates to /login and submits valid credentials (email + password).',
      'Server validates credentials against hashed records (bcrypt, cost factor ≥ 12).',
      'On success, the server issues a signed JWT (RS256) with a role claim and 8-hour expiry.',
      'The client stores the token in an httpOnly, Secure, SameSite=Strict cookie — never localStorage.',
      'The application routes users to role-specific dashboards: teachers and authorities access the management views, while students are redirected to their personal attendance section.',
      'All protected routes validate the JWT on every request via middleware; expired or tampered tokens return HTTP 401.',
      'Refresh tokens (30-day TTL, rotated on use) are stored in the database and revocable by admin.',
      'After 5 consecutive failed attempts, the account is locked for 15 minutes and an email alert is sent.',
      'Logout invalidates the refresh token server-side and clears the cookie.',
    ],
    acceptance: [
      'Valid credentials produce a token with the correct role claim within 300 ms.',
      'Teacher and authority users can access the full attendance management functions, while student users cannot access administrative or teacher-only sections.',
      'Student users are restricted to their own section, personal attendance data, and the check-in flow only.',
      'Invalid credentials return HTTP 401 with no token and no credential detail.',
      'Expired JWT returns HTTP 401 and triggers a refresh-token exchange.',
      'Account lock engages after exactly 5 failures; unlock email dispatched within 60 s.',
      'Logout clears the cookie and blacklists the refresh token; subsequent refresh attempts return 401.',
    ],
    notes: 'Role-based access control must be enforced on both the frontend and backend so students cannot access teacher or authority screens through URL manipulation or direct API requests.',
  },
  {
    id: 'FR-02',
    type: 'functional',
    title: 'Dynamic QR Code Generation',
    priority: 'critical',
    status: 'approved',
    description:
      'The system shall generate time-bound, cryptographically signed QR codes that auto-refresh every 10–15 seconds. Each QR payload encodes a session token valid for exactly one rotation window, preventing screenshot-based replay attacks. The server accepts a live token only once per verified student and rejects expired or reused copies.',
    steps: [
      'Lecturer starts a session; server creates a SessionRecord with a CSPRNG-derived seed.',
      'Server derives a rotation token: HMAC-SHA256(seed + session_id + floor(unix_ts / window_size)).',
      'Token is base64url-encoded and embedded into a QR payload URL: https://app/scan?t={token}&s={session_id}.',
      'Client polls /api/session/{id}/token every 500 ms; server returns the current token and its remaining TTL.',
      'QR component re-renders with the new token and resets its countdown ring.',
      "On the server, any validation request checks that floor(now / window_size) matches the token's generation epoch within ±1 window (clock-skew tolerance).",
      'Previous-epoch tokens are accepted for 2 seconds after rollover to handle in-flight scans.',
      'The window size is configurable per session (10 s, 12 s, or 15 s) by the Lecturer before session start.',
      'The server records a short-lived redemption key for token + student ID so one live classroom QR can serve the roster without allowing the same student to replay a copied token.',
    ],
    acceptance: [
      'QR visually updates within 200 ms of the epoch boundary.',
      'A token captured in frame N is rejected if used in frame N+2.',
      'A token used at the 1-second mark of frame N+1 is accepted (clock-skew window).',
      'HMAC key is never transmitted to any client.',
      'Disabling a session immediately invalidates all pending tokens.',
    ],
    notes:
      'Window size must be stored in the SessionRecord so historical validation remains correct after config changes.',
  },
  {
    id: 'FR-03',
    type: 'functional',
    title: 'Camera-Based QR Scanning',
    priority: 'critical',
    status: 'approved',
    description:
      'Students shall scan the displayed QR code using their smartphone camera directly within the web application. The scanner must operate in real time and handle variable lighting and distance conditions.',
    steps: [
      'The student navigates to your-university-app.com on their mobile browser, enters their student credentials, and taps the Login button to access the student dashboard.',
      'On the student dashboard, the user taps "Scan Attendance" to activate the phone camera directly in the browser using web camera permissions with a browser QR scanner.',
      'The student points their phone camera at the projected QR code displayed on the classroom screen.',
      'The app validates the current token, checks the student’s location and active session context, and verifies that the code is still valid and not expired.',
      'If the QR code is valid, the system records the entry in the database and displays a green checkmark with the message "Attendance Marked Successfully!".',
      'If the QR code is expired or the student is outside the classroom range, the app shows a red alert such as "QR Code Expired" or "Out of Classroom Range".',
      'The student can access their updated attendance percentage and review past attendance logs at any time from their personal dashboard.',
      'App posts { token, session_id, student_id, client_ts } to POST /api/attendance with the JWT in the cookie.',
      'Server responds with 200 OK + attendance record, or a structured error (expired, duplicate, invalid).',
      'UI displays a success state (green check + name + timestamp) or a specific failure message.',
    ],
    acceptance: [
      'Student login succeeds from the mobile browser using valid student credentials and loads the dashboard within a few seconds.',
      'The QR scanner opens directly in the browser and uses the device camera permission flow without requiring a native app.',
      'A valid scan records the attendance entry and shows the green success confirmation message immediately.',
      'An expired QR or out-of-range validation failure displays a clear red alert with actionable guidance.',
      'The attendance history and updated attendance percentage are visible from the student dashboard after a successful check-in.',
      'Decode-to-POST latency under 2 seconds on mid-range 2022+ hardware.',
      'Camera stream stops immediately after a successful decode to conserve battery.',
      'Each token can only register one check-in per student; a second scan returns HTTP 409 Conflict.',
      'Scanning an expired token returns a user-legible "QR expired – ask lecturer to refresh" message.',
      'Permission denial presents actionable copy, not a generic error.',
    ],
    notes: 'iOS Safari requires the page to be served over HTTPS for getUserMedia. Local dev must use a self-signed cert.',
  },
  {
    id: 'FR-04',
    type: 'functional',
    title: 'Server-Side Validation Logic',
    priority: 'critical',
    status: 'approved',
    description:
      'Every check-in request must pass a multi-stage validation pipeline on the server before an AttendanceRecord is written. The pipeline is stateless with respect to the client and deterministic.',
    steps: [
      'Authenticate the request JWT; reject with 401 if missing, expired, or tampered.',
      'Extract session_id from the payload; verify the session exists and is currently active (status = OPEN).',
      'Recompute the expected HMAC token for the current epoch and ±1 epoch. Compare against the submitted token using a constant-time comparison (crypto.timingSafeEqual).',
      'If the token matches, check the nonce table: reject with 409 if this token has already been redeemed by this student.',
      'Write nonce to a Redis SET with TTL = 2 × window_size to prevent replay within the grace window.',
      'Determine check-in status: if client_ts <= session.start_time + grace_period_minutes → PRESENT, else → LATE.',
      'Upsert AttendanceRecord({ session_id, student_id, check_in_ts, status, ip_hash }).',
      "Emit a server-sent event on the session channel so the Lecturer's dashboard updates in real time.",
    ],
    acceptance: [
      'All 8 pipeline stages complete within 150 ms (p95) under 500 concurrent validations.',
      'Token comparison uses constant-time equality; timing oracle attacks are not feasible.',
      'Duplicate check-in within the grace window returns 409 without writing a duplicate record.',
      'IP is stored only as SHA-256(ip + salt); raw IPs are never persisted.',
      'Server-sent event reaches the dashboard within 500 ms of the AttendanceRecord being written.',
    ],
  },
  {
    id: 'FR-04A',
    type: 'functional',
    title: 'Teacher Access & Session Workflow',
    priority: 'high',
    status: 'approved',
    description:
      'Teachers shall access the attendance system through a browser on a classroom computer, laptop, or tablet and use a guided workflow to start a live attendance session, display a dynamic QR code, monitor check-ins, and export attendance results at the end of class.',
    steps: [
      'The teacher opens the university attendance application at https://your-university-app.com/login, signs in with faculty credentials, and lands on the instructor dashboard.',
      'The teacher selects the target course, such as CSE-323 Web Programming, and clicks Start Attendance Session.',
      'The system launches a full-screen attendance view on the classroom display and renders a large QR code tied to the active session.',
      'The QR code automatically refreshes every 10–15 seconds to prevent replay and stale attendance entries.',
      'A live counter displays student names and IDs as they successfully scan in real time during the active session.',
      'Once the class ends, the teacher clicks End Session. The system locks further check-ins and presents export options for the attendance report, including Excel and PDF.',
    ],
    acceptance: [
      'Teacher login and dashboard access works from a standard classroom browser without extra installation steps.',
      'The QR code is visible in full-screen mode and remains readable from the classroom projector or large display.',
      'Student scan activity updates the live roster within one second of successful validation.',
      'The session can be ended and the final report can be exported as a file without leaving the instructor dashboard.',
      'No additional check-ins are accepted once the session is ended and the report has been generated.',
    ],
    notes: 'This workflow is designed for classroom use, especially when the instructor is presenting on a shared projector or screen while monitoring attendance in real time.',
  },
  {
    id: 'FR-05',
    type: 'functional',
    title: 'Report Exports — CSV & PDF',
    priority: 'high',
    status: 'in-review',
    description:
      'Lecturers and Administrators shall export attendance data as a formatted CSV or a print-ready PDF. Exports are scoped to a single session, a date range, or an entire course term.',
    steps: [
      'User opens Reports, selects scope (session / range / term) and format (CSV or PDF).',
      'Client posts to POST /api/reports with { scope, format, filters } and receives a job_id.',
      'Server enqueues a background job; large exports (>1 000 rows) are streamed to an S3-compatible bucket.',
      'For CSV: server streams UTF-8 BOM + header row + data rows as text/csv with Content-Disposition: attachment.',
      'For PDF: server uses Puppeteer headless to render an HTML report template and returns application/pdf.',
      'Client polls GET /api/reports/{job_id} until status = ready, then triggers a browser download via a presigned URL.',
      'Presigned URLs expire after 15 minutes; re-requesting regenerates a new URL for the same job.',
      'Exported files include: student name, ID, email, session name, date, check-in time, and status.',
    ],
    acceptance: [
      'CSV for a 500-row session exports and downloads within 3 seconds.',
      'PDF for the same dataset renders and downloads within 8 seconds.',
      'CSV encoding is UTF-8 with BOM; special characters (accents, CJK) round-trip correctly.',
      'PDF pagination breaks cleanly; no row spans a page boundary.',
      'Presigned URL for a completed job regenerates on re-request without re-running the job.',
    ],
    notes: 'PDF template must be brand-consistent (university logo, footer with export timestamp and user name).',
  },

  // ── Non-Functional ──
  {
    id: 'NFR-01',
    type: 'non-functional',
    title: 'Security — JWT, Token Expiry & Encryption',
    priority: 'critical',
    status: 'approved',
    description:
      'All data in transit and at rest must be encrypted. Authentication tokens must be short-lived, rotatable, and revocable. The system must meet OWASP ASVS Level 2.',
    steps: [
      'TLS 1.3 enforced on all endpoints; HSTS max-age ≥ 31 536 000 seconds with includeSubDomains.',
      'JWTs signed with RS256 (2048-bit RSA). The private key is stored in a secrets manager (Vault / AWS Secrets Manager) and rotated annually.',
      'Access token TTL: 8 hours. Refresh token TTL: 30 days, one-time-use, rotated on every exchange.',
      'Database fields classified as PII (name, email) are encrypted at the column level using AES-256-GCM with per-row IVs.',
      'QR HMAC keys are ephemeral per session and discarded on session close.',
      'Content-Security-Policy header disallows inline scripts and restricts script-src to self.',
      'All API inputs validated against JSON Schema; inputs exceeding length limits return HTTP 422.',
      'Dependency audit runs on every CI build; HIGH/CRITICAL CVEs block merge.',
    ],
    acceptance: [
      'TLS grade A+ on SSL Labs scan.',
      'No credential or key material appears in logs, error responses, or client-accessible storage.',
      'Penetration test (OWASP top 10) passes with no critical or high findings pre-launch.',
      'Refresh token reuse detection: if a stolen token is replayed, the entire token family is revoked.',
    ],
  },
  {
    id: 'NFR-02',
    type: 'non-functional',
    title: 'Performance Targets',
    priority: 'high',
    status: 'approved',
    description:
      'The system must process attendance submissions and QR validations within strict latency budgets to ensure a frictionless check-in experience in large lecture halls.',
    steps: [
      'QR decode-to-POST round trip: ≤ 2 000 ms (p95) on LTE or better network.',
      'Token validation pipeline (server side): ≤ 150 ms (p95) at 500 RPS sustained load.',
      'QR re-render after epoch rollover: ≤ 200 ms.',
      'Dashboard real-time update latency (SSE): ≤ 500 ms after AttendanceRecord write.',
      'Report export: CSV ≤ 3 s, PDF ≤ 8 s for ≤ 500 rows.',
      'Core Web Vitals targets: LCP ≤ 2.5 s, CLS < 0.1, INP ≤ 200 ms on mid-range mobile (Moto G Power class).',
      'API cold start (serverless): ≤ 800 ms; sustained traffic must eliminate cold starts via keep-alive pings.',
      'Load test at 600 concurrent students checking in within a 60-second window must not degrade p95 above 2× baseline.',
    ],
    acceptance: [
      'k6 load test at 600 VU / 60 s reports p95 end-to-end ≤ 2 000 ms and error rate < 0.1%.',
      'Lighthouse mobile score ≥ 85 on the scan page.',
      'No database query exceeds 50 ms without an index; EXPLAIN ANALYZE reviewed for all hot paths.',
    ],
  },
  {
    id: 'NFR-03',
    type: 'non-functional',
    title: 'Mobile Responsiveness',
    priority: 'high',
    status: 'approved',
    description:
      'The student-facing scan flow must be fully operable on smartphones from a 320 px viewport upward. The lecturer dashboard must be responsive down to a 768 px tablet viewport.',
    steps: [
      'Scan page layout is single-column with a minimum tap target of 44 × 44 px for all interactive elements (WCAG 2.5.5).',
      'Camera viewfinder fills the available screen height with a centred targeting overlay; no horizontal scroll.',
      'All text remains legible at system default font size and when the user increases text size to 200%.',
      'Touch events have no click delay; FastClick or equivalent is not required (viewport meta with width=device-width eliminates 300 ms delay on modern browsers).',
      'Dashboard uses CSS Grid breakpoints at 640 px, 768 px, and 1 024 px; columns collapse and sidebars stack.',
      'Images and QR codes are sized with max-width: 100% and intrinsic aspect-ratio to prevent overflow.',
      'Dark mode respects the prefers-color-scheme media query; no flash of incorrect theme on load.',
    ],
    acceptance: [
      'BrowserStack test across Chrome (Android 12+), Safari (iOS 15+), Samsung Internet — no layout breaks.',
      'Axe accessibility scan on the scan page reports zero critical violations.',
      'WCAG 2.1 AA: all visible text contrast ≥ 4.5:1; large text ≥ 3:1.',
    ],
  },

  // ── Constraints ──
  {
    id: 'SC-01',
    type: 'constraint',
    title: 'Hardware — Smartphone Camera Requirement',
    priority: 'high',
    status: 'approved',
    description:
      'QR scanning requires a device with a functioning rear-facing camera and a browser that supports the MediaDevices API. Students without a compatible device must use an alternative check-in method.',
    steps: [
      'Minimum camera resolution: 2 MP autofocus (rear-facing). Fixed-focus cameras may fail in low light.',
      'Alternative: Lecturer can manually record attendance for students with no camera access.',
      'The app detects MediaDevices.getUserMedia support on load; unsupported browsers see a "Manual Check-In" prompt.',
      'Devices must have sufficient CPU to decode QR frames at ≥ 10 fps (equivalent to a 2019 mid-range SoC).',
    ],
    acceptance: [
      'App degrades gracefully when camera API is unavailable — no blank screen or unhandled error.',
      'Manual check-in path (Lecturer-side) is accessible without camera hardware.',
    ],
  },
  {
    id: 'SC-02',
    type: 'constraint',
    title: 'Cross-Browser Compatibility',
    priority: 'high',
    status: 'approved',
    description:
      'The application must function correctly on the browser matrix below. Any feature degrading outside this matrix must present a browser upgrade prompt.',
    steps: [
      'Chrome / Chromium ≥ 108 (desktop + Android)',
      'Safari ≥ 15.4 (macOS + iOS) — camera requires HTTPS; WebRTC/getUserMedia supported since 15.4.',
      'Firefox ≥ 109 (desktop)',
      'Samsung Internet ≥ 19',
      'Edge ≥ 108 (Chromium-based)',
      'Internet Explorer: explicitly not supported. Users see a static upgrade page.',
      'Progressive enhancement: core check-in flow works without JavaScript only at the server-rendered fallback layer.',
    ],
    acceptance: [
      'BrowserStack automated run across the matrix shows zero blocking bugs.',
      'IE11 request serves the upgrade page with HTTP 200 and no JS errors.',
    ],
  },
  {
    id: 'SC-03',
    type: 'constraint',
    title: 'Network & Infrastructure Setup',
    priority: 'medium',
    status: 'in-review',
    description:
      'The deployment environment must meet specific network and infrastructure requirements to support real-time QR rotation and concurrent student check-ins without latency degradation.',
    steps: [
      'Server infrastructure: containerised (Docker) behind a load balancer with sticky sessions for SSE connections.',
      'Redis cluster (≥ 3 nodes) required for nonce storage and session state; Redis Cluster mode or Sentinel for HA.',
      'CDN (Cloudflare or equivalent) must be configured for all static assets; API traffic bypasses CDN.',
      'Institution Wi-Fi must support ≥ 600 simultaneous connected devices on the 5 GHz band in lecture halls.',
      'Minimum server-to-client bandwidth: 1 Mbps per concurrent QR display (SSE stream + QR payload).',
      'Offline mode: if network drops during scanning, the app queues up to 5 check-in attempts with IndexedDB and replays them on reconnection.',
      'DNS TTL for API endpoints: ≤ 60 seconds to allow fast failover during incidents.',
    ],
    acceptance: [
      'Chaos testing: Redis node failure triggers automatic failover within 10 seconds without data loss.',
      'Offline queue persists through a browser tab close and replays on next open.',
      'Load balancer health check passes within 5 seconds of a new container becoming ready.',
    ],
  },
]

const SECTIONS: Section[] = [
  { id: 'overview', code: '§0', label: 'Document Overview', icon: '◈', count: 0 },
  { id: 'functional', code: '§1', label: 'Functional Requirements', icon: '⬡', count: REQUIREMENTS.filter(r => r.type === 'functional').length },
  { id: 'non-functional', code: '§2', label: 'Non-Functional Requirements', icon: '◇', count: REQUIREMENTS.filter(r => r.type === 'non-functional').length },
  { id: 'constraint', code: '§3', label: 'System Constraints', icon: '△', count: REQUIREMENTS.filter(r => r.type === 'constraint').length },
]

const DOCUMENT_METADATA = [
  ['Document ID', 'SRS-QRA-2024-001'],
  ['Version', '1.4.0'],
  ['Status', 'In Review'],
  ['Created', '2024-09-01'],
  ['Last Updated', '2024-09-20'],
  ['Authors', 'Mahdi Islam Chowdhury; Syed Arfat Mahi'],
  ['Reviewers', 'Mahdi Islam Chowdhury; Syed Arfat Mahi'],
  ['Target Release', 'v1.0.0 — 2024-11-15'],
]

const REVISION_HISTORY = [
  { ver: '1.4.0', date: '2024-09-20', author: 'Mahdi Islam Chowdhury', change: 'Added offline queue spec to SC-03; updated performance targets in NFR-02.' },
  { ver: '1.3.0', date: '2024-09-10', author: 'Syed Arfat Mahi', change: 'Expanded FR-04 validation pipeline; added nonce Redis TTL requirement.' },
  { ver: '1.2.0', date: '2024-08-28', author: 'Mahdi Islam Chowdhury', change: 'PDF export via Puppeteer added to FR-05; presigned URL TTL defined.' },
  { ver: '1.1.0', date: '2024-08-14', author: 'Syed Arfat Mahi', change: 'Security section expanded; RS256 key rotation cadence specified.' },
  { ver: '1.0.0', date: '2024-08-01', author: 'Mahdi Islam Chowdhury', change: 'Initial draft approved by the project team.' },
]

const PRIORITY_META: Record<Priority, { label: string; color: string; bg: string; border: string }> = {
  critical: { label: 'CRITICAL', color: '#f43f5e', bg: 'rgba(244,63,94,0.08)', border: 'rgba(244,63,94,0.25)' },
  high:     { label: 'HIGH',     color: '#f59e0b', bg: 'rgba(245,158,11,0.08)', border: 'rgba(245,158,11,0.25)' },
  medium:   { label: 'MEDIUM',   color: '#7c6af7', bg: 'rgba(124,106,247,0.08)', border: 'rgba(124,106,247,0.25)' },
  low:      { label: 'LOW',      color: '#5a5f82', bg: 'rgba(90,95,130,0.08)', border: 'rgba(90,95,130,0.2)' },
}

const STATUS_META: Record<Status, { label: string; color: string; bg: string }> = {
  approved:   { label: 'APPROVED',   color: '#00e87a', bg: 'rgba(0,232,122,0.10)' },
  'in-review':{ label: 'IN REVIEW',  color: '#f59e0b', bg: 'rgba(245,158,11,0.10)' },
  defined:    { label: 'DEFINED',    color: '#5a5f82', bg: 'rgba(90,95,130,0.10)' },
}

// ─── Components ───────────────────────────────────────────────────────────────

function Badge({ priority }: { priority: Priority }) {
  const m = PRIORITY_META[priority]
  return (
    <span style={{
      fontSize: 9, fontFamily: 'var(--font-mono)', fontWeight: 500,
      padding: '2px 7px', borderRadius: 3,
      color: m.color, backgroundColor: m.bg, border: `1px solid ${m.border}`,
      letterSpacing: '0.08em',
    }}>{m.label}</span>
  )
}

function StatusPill({ status }: { status: Status }) {
  const m = STATUS_META[status]
  return (
    <span style={{
      fontSize: 9, fontFamily: 'var(--font-mono)', fontWeight: 500,
      padding: '2px 8px', borderRadius: 10,
      color: m.color, backgroundColor: m.bg,
      letterSpacing: '0.06em',
    }}>{m.label}</span>
  )
}

function RequirementCard({ req, expanded, onToggle }: {
  req: Requirement
  expanded: boolean
  onToggle: () => void
}) {
  return (
    <div style={{
      border: '1px solid var(--color-border)',
      borderRadius: 12,
      overflow: 'hidden',
      transition: 'border-color 0.15s',
    }}
      onMouseEnter={e => (e.currentTarget.style.borderColor = 'var(--color-border-bright)')}
      onMouseLeave={e => (e.currentTarget.style.borderColor = 'var(--color-border)')}
    >
      {/* Card header */}
      <button
        onClick={onToggle}
        style={{
          width: '100%', textAlign: 'left', padding: '18px 22px',
          background: 'none', border: 'none', cursor: 'pointer',
          display: 'flex', alignItems: 'flex-start', gap: 16,
          backgroundColor: expanded ? 'var(--color-surface-2)' : 'var(--color-surface)',
          transition: 'background-color 0.15s',
        }}
      >
        <span style={{
          fontFamily: 'var(--font-mono)', fontSize: 11, fontWeight: 500,
          color: 'var(--color-accent)', minWidth: 52, paddingTop: 2,
        }}>{req.id}</span>

        <div style={{ flex: 1 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 6 }}>
            <span style={{ fontSize: 15, fontWeight: 700, color: 'var(--color-text)' }}>{req.title}</span>
            <Badge priority={req.priority} />
            <StatusPill status={req.status} />
          </div>
          <p style={{ fontSize: 13, color: 'var(--color-subtle)', lineHeight: 1.6, margin: 0 }}>
            {req.description}
          </p>
        </div>

        <span style={{
          fontSize: 16, color: 'var(--color-muted)', transform: expanded ? 'rotate(180deg)' : 'none',
          transition: 'transform 0.2s', flexShrink: 0, paddingTop: 2,
        }}>⌄</span>
      </button>

      {/* Expanded content */}
      {expanded && (
        <div style={{ borderTop: '1px solid var(--color-border)', backgroundColor: 'var(--color-bg)' }}>
          <div style={{ display: 'grid', gridTemplateColumns: req.acceptance ? '1fr 1fr' : '1fr', gap: 0 }}>

            {req.steps && (
              <div style={{ padding: '20px 22px 20px 74px', borderRight: req.acceptance ? '1px solid var(--color-border)' : 'none' }}>
                <p style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--color-muted)', letterSpacing: '0.1em', marginBottom: 14 }}>
                  PROCESS STEPS
                </p>
                <ol style={{ margin: 0, padding: 0, listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {req.steps.map((step, i) => (
                    <li key={i} style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
                      <span style={{
                        fontFamily: 'var(--font-mono)', fontSize: 10, color: 'var(--color-accent)',
                        minWidth: 22, paddingTop: 2, fontWeight: 500,
                      }}>{String(i + 1).padStart(2, '0')}.</span>
                      <span style={{ fontSize: 13, color: 'var(--color-subtle)', lineHeight: 1.65 }}>{step}</span>
                    </li>
                  ))}
                </ol>
              </div>
            )}

            {req.acceptance && (
              <div style={{ padding: '20px 22px' }}>
                <p style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--color-muted)', letterSpacing: '0.1em', marginBottom: 14 }}>
                  ACCEPTANCE CRITERIA
                </p>
                <ul style={{ margin: 0, padding: 0, listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {req.acceptance.map((ac, i) => (
                    <li key={i} style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
                      <span style={{ color: 'var(--color-accent)', fontSize: 14, paddingTop: 1, flexShrink: 0 }}>✓</span>
                      <span style={{ fontSize: 13, color: 'var(--color-subtle)', lineHeight: 1.65 }}>{ac}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          {req.notes && (
            <div style={{
              margin: '0 22px 20px 74px', padding: '12px 16px',
              backgroundColor: 'rgba(124,106,247,0.07)', borderRadius: 8,
              border: '1px solid rgba(124,106,247,0.2)',
            }}>
              <span style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: '#7c6af7', marginRight: 8 }}>NOTE</span>
              <span style={{ fontSize: 12, color: 'var(--color-subtle)' }}>{req.notes}</span>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

// ─── Overview Section ─────────────────────────────────────────────────────────

function Overview() {
  const stats = [
    { label: 'Total Requirements', value: REQUIREMENTS.length, color: 'var(--color-accent)' },
    { label: 'Approved', value: REQUIREMENTS.filter(r => r.status === 'approved').length, color: '#00e87a' },
    { label: 'In Review', value: REQUIREMENTS.filter(r => r.status === 'in-review').length, color: '#f59e0b' },
    { label: 'Critical Priority', value: REQUIREMENTS.filter(r => r.priority === 'critical').length, color: '#f43f5e' },
  ]

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
      {/* Hero */}
      <div style={{
        padding: '32px 36px',
        background: 'linear-gradient(135deg, rgba(0,232,122,0.05) 0%, rgba(124,106,247,0.05) 100%)',
        border: '1px solid var(--color-border)',
        borderRadius: 16,
      }}>
        <div style={{ fontFamily: 'var(--font-mono)', fontSize: 10, color: 'var(--color-accent)', letterSpacing: '0.12em', marginBottom: 12 }}>
          SOFTWARE REQUIREMENTS SPECIFICATION
        </div>
        <h1 style={{ fontSize: 28, fontWeight: 800, color: 'var(--color-text)', margin: '0 0 8px', letterSpacing: '-0.5px', lineHeight: 1.2 }}>
          Dynamic QR Attendance System
        </h1>
        <p style={{ fontSize: 14, color: 'var(--color-subtle)', lineHeight: 1.7, margin: '0 0 24px', maxWidth: 680 }}>
          This document specifies the functional requirements, non-functional requirements, and system
          constraints for a web-based attendance platform that uses rotating, time-bound QR codes to
          authenticate student presence in real time.
        </p>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 12 }}>
          {stats.map(s => (
            <div key={s.label} style={{ backgroundColor: 'var(--color-surface)', border: '1px solid var(--color-border)', borderRadius: 10, padding: '14px 16px' }}>
              <div style={{ fontSize: 26, fontWeight: 700, color: s.color, fontFamily: 'var(--font-mono)', lineHeight: 1, marginBottom: 6 }}>{s.value}</div>
              <div style={{ fontSize: 11, color: 'var(--color-muted)' }}>{s.label}</div>
            </div>
          ))}
        </div>
      </div>

      {/* Teacher workflow */}
      <div style={{ backgroundColor: 'var(--color-surface)', border: '1px solid var(--color-border)', borderRadius: 12, padding: '22px 24px' }}>
        <p style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--color-muted)', letterSpacing: '0.1em', marginBottom: 18 }}>HOW TEACHERS ACCESS & USE THE SYSTEM</p>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.4fr', gap: 20 }}>
          <div style={{ padding: '14px 16px', borderRadius: 10, backgroundColor: 'var(--color-surface-2)', border: '1px solid var(--color-border)' }}>
            <p style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--color-accent)', letterSpacing: '0.08em', marginBottom: 10 }}>ACCESS ROUTE</p>
            <p style={{ fontSize: 13, color: 'var(--color-subtle)', lineHeight: 1.7, margin: 0 }}>
              Teachers log in through a web browser on a laptop, tablet, or classroom PC connected to the classroom projector or screen.
            </p>
          </div>

          <div>
            <ol style={{ margin: 0, paddingLeft: 20, display: 'flex', flexDirection: 'column', gap: 12 }}>
              <li style={{ fontSize: 13, color: 'var(--color-subtle)', lineHeight: 1.65 }}>
                <strong style={{ color: 'var(--color-text)' }}>Login & Dashboard:</strong> The teacher opens the university app login page, signs in with faculty credentials, and lands on the instructor dashboard.
              </li>
              <li style={{ fontSize: 13, color: 'var(--color-subtle)', lineHeight: 1.65 }}>
                <strong style={{ color: 'var(--color-text)' }}>Select Class Session:</strong> They choose the course, such as CSE-323 Web Programming, and click <strong>Start Attendance Session</strong>.
              </li>
              <li style={{ fontSize: 13, color: 'var(--color-subtle)', lineHeight: 1.65 }}>
                <strong style={{ color: 'var(--color-text)' }}>Display Dynamic QR:</strong> The system launches full-screen mode on the projector and shows a large, time-sensitive QR code that automatically refreshes every 10–15 seconds.
              </li>
              <li style={{ fontSize: 13, color: 'var(--color-subtle)', lineHeight: 1.65 }}>
                <strong style={{ color: 'var(--color-text)' }}>Live Monitoring:</strong> Alongside the QR code, a live counter displays the names and IDs of students as they successfully scan in real time.
              </li>
              <li style={{ fontSize: 13, color: 'var(--color-subtle)', lineHeight: 1.65 }}>
                <strong style={{ color: 'var(--color-text)' }}>End Session & Export:</strong> Once the session ends, the teacher clicks <strong>End Session</strong>. The system locks further entries and presents export options. The teacher can choose each option one by one:
                <ul style={{ marginTop: 8, paddingLeft: 18, display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <li>1. Download Excel sheet (.xlsx)</li>
                  <li>2. Download CSV file</li>
                  <li>3. Generate PDF report</li>
                </ul>
              </li>
            </ol>
          </div>
        </div>
      </div>

      {/* Document metadata */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
        <div style={{ backgroundColor: 'var(--color-surface)', border: '1px solid var(--color-border)', borderRadius: 12, padding: '20px 22px' }}>
          <p style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--color-muted)', letterSpacing: '0.1em', marginBottom: 16 }}>DOCUMENT METADATA</p>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {DOCUMENT_METADATA.map(([k, v]) => (
              <div key={k} style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid var(--color-border)', paddingBottom: 8 }}>
                <span style={{ fontSize: 12, color: 'var(--color-muted)', fontFamily: 'var(--font-mono)' }}>{k}</span>
                <span style={{ fontSize: 12, color: 'var(--color-subtle)', fontWeight: 500 }}>{v}</span>
              </div>
            ))}
          </div>
        </div>

        <div style={{ backgroundColor: 'var(--color-surface)', border: '1px solid var(--color-border)', borderRadius: 12, padding: '20px 22px' }}>
          <p style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--color-muted)', letterSpacing: '0.1em', marginBottom: 16 }}>SCOPE & ACTORS</p>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {[
              { actor: 'Lecturer', perms: 'Start/stop sessions, view live dashboard, export reports, manual check-in override.' },
              { actor: 'Student', perms: 'Scan QR to check in. View own attendance history.' },
              { actor: 'Administrator', perms: 'Manage users, courses, and system configuration. Access all reports.' },
            ].map(({ actor, perms }) => (
              <div key={actor} style={{ padding: '12px 14px', backgroundColor: 'var(--color-surface-2)', borderRadius: 8, border: '1px solid var(--color-border)' }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--color-accent)', marginBottom: 4 }}>{actor}</div>
                <div style={{ fontSize: 12, color: 'var(--color-subtle)', lineHeight: 1.6 }}>{perms}</div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Revision history */}
      <div style={{ backgroundColor: 'var(--color-surface)', border: '1px solid var(--color-border)', borderRadius: 12, overflow: 'hidden' }}>
        <div style={{ padding: '14px 22px', borderBottom: '1px solid var(--color-border)' }}>
          <span style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--color-muted)', letterSpacing: '0.1em' }}>REVISION HISTORY</span>
        </div>
        {REVISION_HISTORY.map((r, i) => (
          <div key={r.ver} style={{
            display: 'grid', gridTemplateColumns: '80px 100px 130px 1fr',
            padding: '11px 22px', borderBottom: i < 4 ? '1px solid var(--color-border)' : 'none',
            fontSize: 12,
          }}>
            <span style={{ fontFamily: 'var(--font-mono)', color: 'var(--color-accent)' }}>{r.ver}</span>
            <span style={{ color: 'var(--color-muted)' }}>{r.date}</span>
            <span style={{ color: 'var(--color-subtle)' }}>{r.author}</span>
            <span style={{ color: 'var(--color-subtle)' }}>{r.change}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

// ─── Main SRS View ────────────────────────────────────────────────────────────

export default function SRS() {
  const [activeSection, setActiveSection] = useState('overview')
  const [expandedId, setExpandedId] = useState<string | null>('FR-01')

  const filtered = REQUIREMENTS.filter(r => r.type === activeSection)
  const section = SECTIONS.find(s => s.id === activeSection)!

  const toggleExpand = (id: string) => setExpandedId(prev => prev === id ? null : id)
  const handleDownloadPdf = () => {
    const printWindow = window.open('', '_blank')
    if (!printWindow) return

    const escapeHtml = (value: string | number) => {
      const entities: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
      return String(value).replace(/[&<>"']/g, character => entities[character])
    }
    const metadataRows = DOCUMENT_METADATA.map(([label, value]) => `<tr><th>${escapeHtml(label)}</th><td>${escapeHtml(value)}</td></tr>`).join('')
    const historyRows = REVISION_HISTORY.map(revision => `<tr><td>${escapeHtml(revision.ver)}</td><td>${escapeHtml(revision.date)}</td><td>${escapeHtml(revision.author)}</td><td>${escapeHtml(revision.change)}</td></tr>`).join('')
    const requirementSections = SECTIONS.filter(item => item.id !== 'overview').map(item => {
      const requirements = REQUIREMENTS.filter(requirement => requirement.type === item.id)
      const cards = requirements.map(requirement => `
        <article>
          <h3>${escapeHtml(requirement.id)} · ${escapeHtml(requirement.title)}</h3>
          <p class="tags"><strong>Priority:</strong> ${escapeHtml(PRIORITY_META[requirement.priority].label)} · <strong>Status:</strong> ${escapeHtml(STATUS_META[requirement.status].label)}</p>
          <p>${escapeHtml(requirement.description)}</p>
          ${requirement.steps?.length ? `<h4>Process steps</h4><ol>${requirement.steps.map(step => `<li>${escapeHtml(step)}</li>`).join('')}</ol>` : ''}
          ${requirement.acceptance?.length ? `<h4>Acceptance criteria</h4><ul>${requirement.acceptance.map(item => `<li>${escapeHtml(item)}</li>`).join('')}</ul>` : ''}
          ${requirement.notes ? `<p class="note"><strong>Note:</strong> ${escapeHtml(requirement.notes)}</p>` : ''}
        </article>
      `).join('')
      return `<section><h2>${escapeHtml(item.code)} ${escapeHtml(item.label)}</h2>${cards || '<p>No requirements listed.</p>'}</section>`
    }).join('')

    printWindow.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Dynamic QR Attendance System SRS</title><style>
      @page{size:A4;margin:16mm}body{font-family:Arial,sans-serif;color:#172033;font-size:11pt;line-height:1.55}h1{font-size:24pt;margin:5px 0 8px}h2{font-size:17pt;margin:24px 0 10px;border-bottom:2px solid #16945f;padding-bottom:5px}h3{font-size:13pt;margin:0 0 4px}h4{font-size:10pt;margin:12px 0 4px}p{margin:6px 0}.eyebrow{font-size:9pt;font-weight:bold;letter-spacing:.08em;color:#16875a}table{width:100%;border-collapse:collapse;margin:8px 0 18px}th,td{padding:6px 8px;border:1px solid #cbd5e1;text-align:left;vertical-align:top}th{width:22%;background:#f1f5f9}article{margin:12px 0;padding:12px;border:1px solid #cbd5e1;border-radius:5px;break-inside:avoid}.tags{font-size:9pt;color:#475569}li{margin:3px 0}.note{padding:8px;background:#f1f5f9}.intro{max-width:680px}
    </style></head><body>
      <header><div class="eyebrow">SOFTWARE REQUIREMENTS SPECIFICATION</div><h1>Dynamic QR Attendance System</h1><p class="intro">Functional requirements, non-functional requirements, and system constraints for a web-based attendance platform using rotating, time-bound QR codes.</p></header>
      <section><h2>Document metadata</h2><table><tbody>${metadataRows}</tbody></table></section>
      <section><h2>Revision history</h2><table><thead><tr><th>Version</th><th>Date</th><th>Author</th><th>Change</th></tr></thead><tbody>${historyRows}</tbody></table></section>
      ${requirementSections}
    </body></html>`)
    printWindow.document.close()
    printWindow.setTimeout(() => {
      printWindow.focus()
      printWindow.print()
    }, 250)
  }

  return (
    <div className="srs-layout" style={{ display: 'grid', gridTemplateColumns: '240px 1fr', minHeight: 'calc(100dvh - 56px)' }}>

      {/* ── SRS Sidebar ── */}
      <nav style={{ borderRight: '1px solid var(--color-border)', backgroundColor: 'var(--color-surface)', padding: '20px 0', display: 'flex', flexDirection: 'column' }}>
        <div style={{ padding: '0 16px 16px', borderBottom: '1px solid var(--color-border)' }}>
          <p style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--color-muted)', letterSpacing: '0.1em', marginBottom: 10 }}>SECTIONS</p>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            {SECTIONS.map(s => (
              <button key={s.id} onClick={() => setActiveSection(s.id)} style={{
                display: 'flex', alignItems: 'center', gap: 10, padding: '9px 12px',
                borderRadius: 8, border: 'none', cursor: 'pointer', textAlign: 'left',
                backgroundColor: activeSection === s.id ? 'var(--color-accent-dim)' : 'transparent',
                outline: activeSection === s.id ? '1px solid rgba(0,232,122,0.25)' : '1px solid transparent',
                transition: 'all 0.15s',
              }}>
                <span style={{ fontSize: 13, color: activeSection === s.id ? 'var(--color-accent)' : 'var(--color-muted)' }}>{s.icon}</span>
                <span style={{ fontSize: 11, fontFamily: 'var(--font-mono)', color: 'var(--color-muted)', minWidth: 20 }}>{s.code}</span>
                <span style={{ fontSize: 12, fontWeight: 600, color: activeSection === s.id ? 'var(--color-text)' : 'var(--color-subtle)', lineHeight: 1.3, flex: 1 }}>{s.label}</span>
                {s.count > 0 && (
                  <span style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--color-muted)', backgroundColor: 'var(--color-surface-2)', padding: '1px 6px', borderRadius: 4, border: '1px solid var(--color-border)' }}>
                    {s.count}
                  </span>
                )}
              </button>
            ))}
          </div>
        </div>

        {/* Priority legend */}
        <div style={{ padding: '16px', borderBottom: '1px solid var(--color-border)' }}>
          <p style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--color-muted)', letterSpacing: '0.1em', marginBottom: 10 }}>PRIORITY</p>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {(Object.entries(PRIORITY_META) as [Priority, typeof PRIORITY_META[Priority]][]).map(([p, m]) => (
              <div key={p} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ width: 6, height: 6, borderRadius: '50%', backgroundColor: m.color, flexShrink: 0 }} />
                <span style={{ fontSize: 11, color: 'var(--color-muted)' }}>{m.label}</span>
                <span style={{ marginLeft: 'auto', fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--color-muted)' }}>
                  {REQUIREMENTS.filter(r => r.priority === p).length}
                </span>
              </div>
            ))}
          </div>
        </div>

        <div style={{ padding: '16px', marginTop: 'auto' }}>
          <div style={{ padding: '12px 14px', backgroundColor: 'var(--color-surface-2)', borderRadius: 8, border: '1px solid var(--color-border)' }}>
            <div style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--color-muted)', marginBottom: 6 }}>DOCUMENT VERSION</div>
            <div style={{ fontSize: 15, fontWeight: 700, fontFamily: 'var(--font-mono)', color: 'var(--color-accent)' }}>v1.4.0</div>
            <div style={{ fontSize: 10, color: 'var(--color-muted)', marginTop: 2 }}>2024-09-20 · In Review</div>
          </div>
        </div>
      </nav>

      {/* ── Content Area ── */}
      <div className="srs-content" style={{ padding: 28, overflowY: 'auto' }}>
        <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 14 }}>
          <button type="button" className="action-button primary" onClick={handleDownloadPdf}>Download SRS PDF</button>
        </div>
        {activeSection === 'overview' ? (
          <Overview />
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16, maxWidth: 1100 }}>
            {/* Section header */}
            <div style={{ marginBottom: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 8 }}>
                <span style={{ fontFamily: 'var(--font-mono)', fontSize: 12, color: 'var(--color-accent)' }}>{section.code}</span>
                <h2 style={{ fontSize: 22, fontWeight: 800, color: 'var(--color-text)', margin: 0, letterSpacing: '-0.3px' }}>{section.label}</h2>
                <span style={{ fontFamily: 'var(--font-mono)', fontSize: 11, color: 'var(--color-muted)', marginLeft: 4, backgroundColor: 'var(--color-surface)', padding: '2px 8px', borderRadius: 6, border: '1px solid var(--color-border)' }}>
                  {section.count} requirements
                </span>
              </div>
              <p style={{ fontSize: 13, color: 'var(--color-muted)', margin: 0 }}>
                Click any card to expand its process steps and acceptance criteria.
              </p>
            </div>

            {filtered.map(req => (
              <RequirementCard
                key={req.id}
                req={req}
                expanded={expandedId === req.id}
                onToggle={() => toggleExpand(req.id)}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
