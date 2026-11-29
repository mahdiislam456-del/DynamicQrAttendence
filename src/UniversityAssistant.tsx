import { useState } from 'react'
import { askUniversityAssistant } from './api'

type ChatMessage = {
  id: number
  sender: 'student' | 'assistant'
  text: string
  sources: string[]
}

export default function UniversityAssistant({ theme, token }: { theme: 'dark' | 'light'; token: string }) {
  const [question, setQuestion] = useState('')
  const [isLoading, setIsLoading] = useState(false)
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 0,
      sender: 'assistant',
      text: 'Hello! I can help with Metropolitan University departments, programs, campus facilities, academic offices, notices, and approved teacher information.',
      sources: [],
    },
  ])

  const sendQuestion = async () => {
    const cleanQuestion = question.trim()
    if (!cleanQuestion || isLoading) return
    setQuestion('')
    setMessages(current => [...current, { id: Date.now(), sender: 'student', text: cleanQuestion, sources: [] }])
    setIsLoading(true)
    try {
      const response = await askUniversityAssistant(token, cleanQuestion)
      setMessages(current => [...current, { id: Date.now() + 1, sender: 'assistant', text: response.answer, sources: response.sources || [] }])
    } catch (error: any) {
      const detail = error instanceof Error && error.message ? error.message : 'Unable to connect to the university assistant. Check that the server is running and try again.'
      setMessages(current => [...current, { id: Date.now() + 1, sender: 'assistant', text: detail, sources: [] }])
    } finally {
      setIsLoading(false)
    }
  }

  const suggestions = ['List departments', 'Teacher information', 'Campus facilities', 'Academic offices', 'Admission information']
  const panelBackground = theme === 'light' ? '#ffffff' : 'rgba(15,23,42,0.82)'
  const textColor = theme === 'light' ? '#111827' : '#edf3ff'
  const mutedColor = theme === 'light' ? '#5d6b85' : '#bac5ea'

  return (
    <main style={{ minHeight: '100dvh', padding: 28, background: theme === 'light' ? '#f5f8ff' : '#070b14', color: textColor }}>
      <div style={{ maxWidth: 900, margin: '0 auto' }}>
        <div style={{ marginBottom: 18 }}>
          <div style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--color-accent)', letterSpacing: '0.12em' }}>STUDENT UNIVERSITY ASSISTANT</div>
          <h1 style={{ margin: '8px 0 6px', fontSize: 30 }}>AI University Guide</h1>
          <p style={{ margin: 0, color: mutedColor }}>Verified university information with source notes. For confidential or current personal matters, contact the relevant office.</p>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 14 }}>
          {suggestions.map(suggestion => (
            <button key={suggestion} type="button" className="action-button subtle" onClick={() => setQuestion(suggestion)}>{suggestion}</button>
          ))}
        </div>

        <section style={{ height: 'min(590px, 68dvh)', minHeight: 420, border: '1px solid var(--color-border)', borderRadius: 12, background: panelBackground, display: 'grid', gridTemplateRows: '1fr auto' }}>
          <div style={{ padding: 18, overflowY: 'auto', display: 'grid', alignContent: 'start', gap: 12 }}>
            {messages.map(message => (
              <div key={message.id} style={{ justifySelf: message.sender === 'student' ? 'end' : 'start', maxWidth: '86%', padding: '12px 14px', borderRadius: 12, borderTopRightRadius: message.sender === 'student' ? 3 : 12, borderTopLeftRadius: message.sender === 'assistant' ? 3 : 12, background: message.sender === 'student' ? 'var(--color-accent)' : theme === 'light' ? '#edf2fb' : '#111a2d', color: message.sender === 'student' ? '#052b19' : textColor }}>
                <div style={{ whiteSpace: 'pre-wrap', lineHeight: 1.55 }}>{message.text}</div>
                {message.sources.length > 0 && <div style={{ marginTop: 10, fontSize: 11, color: message.sender === 'student' ? '#1b5a3a' : mutedColor }}><strong>Sources:</strong> {message.sources.join(' · ')}</div>}
              </div>
            ))}
            {isLoading && <div style={{ justifySelf: 'start', color: mutedColor, fontSize: 13 }}>Searching approved university information...</div>}
          </div>

          <form onSubmit={event => { event.preventDefault(); void sendQuestion() }} style={{ display: 'flex', gap: 10, padding: 12, borderTop: '1px solid var(--color-border)' }}>
            <input value={question} onChange={event => setQuestion(event.target.value)} placeholder="Ask about departments, teachers, facilities, offices..." aria-label="University question" style={{ flex: 1, minWidth: 0, border: '1px solid var(--color-border)', borderRadius: 8, padding: '11px 12px', background: theme === 'light' ? '#fff' : '#0b1220', color: textColor }} />
            <button type="submit" className="action-button primary" disabled={isLoading || !question.trim()}>{isLoading ? 'Thinking...' : 'Ask'}</button>
          </form>
        </section>
      </div>
    </main>
  )
}
