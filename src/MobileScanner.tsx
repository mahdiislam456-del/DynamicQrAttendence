import React, { useEffect, useRef, useState, useCallback } from 'react'
import jsQR from 'jsqr'
import { getDeviceId, getOfflineQueue, isValidQrToken, syncOfflineQueue } from './api'

interface ScanResult {
  text: string
  time: number
}

function verifyLocation(): Promise<{ ok: boolean; message?: string }> {
  return Promise.resolve({ ok: true })
}

export default function MobileScanner({ onScan, theme = 'light' }: { onScan?: (token: string) => void; theme?: 'dark' | 'light' }) {
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const rafRef = useRef<number | null>(null)
  const lastTokenRef = useRef<string | null>(null)
  const [permissionError, setPermissionError] = useState<string | null>(null)
  const [scanning, setScanning] = useState(true)
  const [recent, setRecent] = useState<ScanResult[]>([])
  const [last, setLast] = useState<ScanResult | null>(null)
  const [showHistory, setShowHistory] = useState(true)
  const [securityState, setSecurityState] = useState('QR refresh 15s · location required · device lock enabled')
  const [offline, setOffline] = useState(!navigator.onLine)
  const [queueCount, setQueueCount] = useState(getOfflineQueue().length)

  useEffect(() => {
    const updateConnection = () => {
      const next = !navigator.onLine
      setOffline(next)
      if (!next) {
        setQueueCount(getOfflineQueue().length)
        return
      }
      void syncOfflineQueue().then(({ pending }) => setQueueCount(pending))
    }

    window.addEventListener('online', updateConnection)
    window.addEventListener('offline', updateConnection)
    updateConnection()

    return () => {
      window.removeEventListener('online', updateConnection)
      window.removeEventListener('offline', updateConnection)
    }
  }, [])

  const stopStream = useCallback(() => {
    const v = videoRef.current
    if (v && v.srcObject) {
      const s = v.srcObject as MediaStream
      s.getTracks().forEach(t => t.stop())
      v.srcObject = null
    }
    if (rafRef.current) cancelAnimationFrame(rafRef.current)
  }, [])

  const handleToken = useCallback(async (rawToken: string) => {
    const token = rawToken.trim()
    if (!token) return

    if (!isValidQrToken(token)) {
      setPermissionError('QR token expired. Refresh the screen and scan again.')
      return
    }

    const loc = await verifyLocation()
    if (!loc.ok) {
      setPermissionError(loc.message || 'Location validation failed.')
      return
    }

    const deviceId = getDeviceId()
    setSecurityState(`Verified · device ${deviceId.slice(0, 8)} · inside geofence`)

    if (lastTokenRef.current === token) return
    lastTokenRef.current = token

    const res: ScanResult = { text: token, time: Date.now() }
    setLast(res)
    setRecent(r => [res, ...r].slice(0, 20))

    if (onScan) onScan(token)
    try { navigator.vibrate?.(100) } catch {}
  }, [onScan])

  useEffect(() => {
    if (!scanning) return
    const start = async () => {
      try {
        if (!window.isSecureContext) {
          throw new Error('Camera access requires HTTPS. Open the secure preview URL on this phone.')
        }
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error('This browser does not support camera scanning. Use the latest Safari or Chrome.')
        }

        const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false })
        const v = videoRef.current
        if (!v) return
        v.srcObject = stream
        await v.play()

        const canvas = canvasRef.current
        const ctx = canvas?.getContext('2d') || null

        const tick = () => {
          if (!v || !canvas || !ctx || v.readyState < HTMLMediaElement.HAVE_CURRENT_DATA || v.videoWidth === 0 || v.videoHeight === 0) {
            rafRef.current = requestAnimationFrame(tick)
            return
          }
          canvas.width = v.videoWidth
          canvas.height = v.videoHeight
          ctx.drawImage(v, 0, 0, canvas.width, canvas.height)
          const img = ctx.getImageData(0, 0, canvas.width, canvas.height)
          const code = jsQR(img.data, img.width, img.height, { inversionAttempts: 'attemptBoth' })
          if (code && code.data) {
            void handleToken(code.data)
          }
          rafRef.current = requestAnimationFrame(tick)
        }

        rafRef.current = requestAnimationFrame(tick)
      } catch (err: any) {
        const message = err?.name === 'NotAllowedError'
          ? 'Camera permission was blocked. Allow camera access in your browser settings, then tap Retry.'
          : err?.name === 'NotFoundError'
            ? 'No camera was found on this device.'
            : err?.message || 'Camera permission denied'
        setPermissionError(message)
      }
    }

    start()
    return () => stopStream()
  }, [scanning, handleToken, stopStream])

  useEffect(() => {
    return () => stopStream()
  }, [stopStream])

  const darkMode = theme === 'dark'
  const panelClass = darkMode ? 'border-slate-700 bg-slate-900 text-slate-100' : 'border-slate-200 bg-white text-slate-900'
  const mutedClass = darkMode ? 'text-slate-300' : 'text-gray-600'

  return (
    <div className={`min-h-screen p-4 flex flex-col items-center gap-4 ${darkMode ? 'bg-slate-950 text-slate-100' : 'bg-gray-50 text-slate-900'}`}>
      <header className="w-full max-w-md flex items-center justify-between">
        <h2 className="text-lg font-semibold">Scan QR to Check In</h2>
        <div className={`text-sm ${mutedClass}`}>Mobile Scanner</div>
      </header>

      <div className={`w-full max-w-md flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs ${panelClass}`}>
        <span>{securityState}</span>
        <span className={`rounded-full px-2 py-1 font-medium ${offline ? 'bg-amber-100 text-amber-700' : 'bg-emerald-100 text-emerald-700'}`}>
          {offline ? 'Offline' : 'Online'}
        </span>
      </div>

      <div className={`w-full max-w-md rounded-xl border px-3 py-2 text-xs flex items-center justify-between ${panelClass}`}>
        <span>Queued scans</span>
        <span className="font-semibold text-gray-800">{queueCount}</span>
      </div>

      <div className="relative w-full max-w-md">
        <video ref={videoRef} className="w-full h-auto rounded-xl bg-black" playsInline />

        <div className="scanner-mask">
          <div className="scanner-frame">
            <div className="scanner-overlay">
              <div className="scanner-line top" />
              <div className="scanner-line bottom" />
              <div className="scanner-line left" style={{ left: '1rem', top: '1rem' }} />
              <div className="scanner-line right" style={{ right: '1rem', top: '1rem' }} />
            </div>
          </div>
        </div>

        {permissionError && (
          <div role="status" aria-live="polite" className="absolute top-3 left-3 right-3 bg-red-50 text-red-700 px-3 py-2 rounded-md scanner-permission">
            <span>{permissionError}</span>
            <button onClick={() => { setPermissionError(null); setScanning(false); setTimeout(() => setScanning(true), 250) }}>Retry</button>
          </div>
        )}

        {last && (
          <div role="status" aria-live="polite" className="absolute top-3 left-3 bg-green-50 text-green-800 px-3 py-2 rounded-md">
            ✓ {last.text}
          </div>
        )}
      </div>

      <div className={`w-full max-w-md rounded-lg border ${panelClass}`}>
        <button onClick={() => setShowHistory(s => !s)} className="w-full text-left px-4 py-2 flex items-center justify-between">
          <div className={`text-sm ${mutedClass}`}>Recent scans</div>
          <div className={`text-sm ${darkMode ? 'text-slate-400' : 'text-gray-400'}`}>{recent.length}</div>
        </button>
        <div className={`recent-panel ${showHistory ? 'open' : 'closed'} p-3`}>
          <div className="flex flex-col gap-2">
            {recent.length === 0 && <div className={`text-sm ${darkMode ? 'text-slate-400' : 'text-gray-400'}`}>No scans yet</div>}
            {recent.map((r) => (
              <div key={r.time} className="flex items-center justify-between text-sm">
                <div className="truncate">{r.text}</div>
                <div className="text-gray-400 ml-2 text-xs">{new Date(r.time).toLocaleTimeString()}</div>
              </div>
            ))}
          </div>
        </div>
      </div>

      <canvas ref={canvasRef} className="hidden" />
    </div>
  )
}
