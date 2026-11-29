import React from 'react'
import { getCheckins } from './api'

type HistoryCourse = { id: string; course: string; title: string; section?: string }

function sessionIdFromToken(token: unknown) {
  if (typeof token !== 'string') return ''
  const parts = token.split('-')
  return parts.length >= 7 ? parts.slice(1, -5).join('-') : ''
}

export default function CheckinsPage({ studentId, teacherName, courses = [] }: { studentId?: string; teacherName?: string; courses?: HistoryCourse[] }) {
  const isStudentView = studentId !== undefined
  const isTeacherView = teacherName !== undefined
  const items = getCheckins(studentId)
  const [selectedCourseId, setSelectedCourseId] = React.useState(courses[0]?.id || '')

  React.useEffect(() => {
    if (!courses.some(course => course.id === selectedCourseId)) {
      setSelectedCourseId(courses[0]?.id || '')
    }
  }, [courses, selectedCourseId])

  const selectedCourse = courses.find(course => course.id === selectedCourseId)
  const visibleItems = isTeacherView
    ? selectedCourse ? items.filter(item => sessionIdFromToken(item.token) === selectedCourse.id) : []
    : items

  return (
    <div style={{ padding: 24 }}>
      <div style={{ fontSize: 18, fontWeight: 700, marginBottom: 12 }}>{isStudentView ? 'My Attendance History' : isTeacherView ? 'Course Attendance History' : 'Check-in History'}</div>
      {isTeacherView && <div style={{ display: 'grid', gap: 8, maxWidth: 560, marginBottom: 16 }}>
        <label htmlFor="history-course" style={{ fontSize: 11, color: 'var(--color-muted)' }}>Course section</label>
        <select id="history-course" aria-label="Course section" value={selectedCourseId} onChange={event => setSelectedCourseId(event.target.value)} style={{ padding: '10px 12px', border: '1px solid var(--color-border)', borderRadius: 8, background: 'var(--control-bg)', color: 'var(--control-text)' }}>
          {courses.length === 0 && <option value="">No courses assigned</option>}
          {courses.map(course => <option key={course.id} value={course.id}>{course.course} · Section {course.section || 'A'} — {course.title}</option>)}
        </select>
        {selectedCourse && <div style={{ fontSize: 12, color: 'var(--color-muted)' }}>{selectedCourse.course} · Section {selectedCourse.section || 'A'} · {selectedCourse.title}</div>}
      </div>}
      <div style={{ backgroundColor: 'var(--color-surface)', border: '1px solid var(--color-border)', borderRadius: 12, padding: 12 }}>
        {isTeacherView && courses.length === 0 && <div style={{ color: 'var(--color-muted)' }}>No course sections are assigned to this teacher.</div>}
        {isTeacherView && courses.length > 0 && visibleItems.length === 0 && <div style={{ color: 'var(--color-muted)' }}>No check-ins recorded for this course section yet.</div>}
        {!isTeacherView && visibleItems.length === 0 && <div style={{ color: 'var(--color-muted)' }}>No attendance records yet.</div>}
        {visibleItems.map((it: any, index: number) => (
          <div key={`${it.time}-${index}`} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '8px 6px', borderBottom: '1px dashed var(--color-border)' }}>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 13, color: 'var(--color-text)' }}>{isTeacherView ? `${it.student?.name || 'Registered student'} · ${it.student?.studentId || 'No student ID'}` : it.eventType || it.action || 'Check-in'}</div>
              {isTeacherView && <div style={{ fontSize: 11, color: 'var(--color-muted)' }}>{it.eventType || it.action || 'Check-in'}</div>}
            </div>
            <div style={{ fontSize: 12, color: 'var(--color-muted)' }}>{new Date(it.time).toLocaleString()}</div>
          </div>
        ))}
      </div>
    </div>
  )
}
