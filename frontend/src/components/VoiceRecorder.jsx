import { useState, useRef, useEffect } from 'react'
import { Trash2, Send } from 'lucide-react'

function getSupportedAudioMimeType() {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return ''
  }
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/ogg;codecs=opus',
    'audio/ogg',
    'audio/mp4',
  ]
  return candidates.find((type) => MediaRecorder.isTypeSupported(type)) || ''
}

export function VoiceRecorder({ onSend, onCancel }) {
  const [seconds, setSeconds] = useState(0)
  const [error, setError] = useState('')
  const mediaRecorderRef = useRef(null)
  const chunksRef = useRef([])
  const samplesRef = useRef([])
  const streamRef = useRef(null)
  const timerRef = useRef(null)
  const analyserRef = useRef(null)
  const audioCtxRef = useRef(null)
  const cancelledRef = useRef(false)

  useEffect(() => {
    let active = true

    async function startRecording() {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
        if (!active) {
          stream.getTracks().forEach((t) => t.stop())
          return
        }
        streamRef.current = stream

        const preferredMime = getSupportedAudioMimeType()
        const recorder = preferredMime
          ? new MediaRecorder(stream, { mimeType: preferredMime })
          : new MediaRecorder(stream)
        const resolvedMime = (recorder.mimeType || preferredMime || 'audio/webm').split(';')[0]
        mediaRecorderRef.current = recorder
        chunksRef.current = []
        samplesRef.current = []

        // Sample waveform amplitude while recording
        try {
          const AudioCtx = window.AudioContext || window.webkitAudioContext
          const ctx = new AudioCtx()
          audioCtxRef.current = ctx
          const source = ctx.createMediaStreamSource(stream)
          const analyser = ctx.createAnalyser()
          analyser.fftSize = 64
          source.connect(analyser)
          analyserRef.current = analyser
        } catch {
          // Optional waveform sampling
        }

        recorder.ondataavailable = (e) => {
          if (e.data && e.data.size > 0) {
            chunksRef.current.push(e.data)
          }
        }

        recorder.onstop = () => {
          stream.getTracks().forEach((t) => t.stop())
          audioCtxRef.current?.close().catch(() => {})
          if (cancelledRef.current) return

          const blob = new Blob(chunksRef.current, { type: resolvedMime })
          const rawSamples = samplesRef.current
          const normalizedWaveform =
            rawSamples.length > 0
              ? rawSamples.slice(0, 24)
              : [0.4, 0.7, 0.5, 0.8, 0.6, 0.9, 0.4, 0.7, 0.6, 0.5, 0.8, 0.4]

          const ext = resolvedMime.includes('mp4')
            ? 'mp4'
            : resolvedMime.includes('ogg')
              ? 'ogg'
              : 'webm'
          const file = new File([blob], `voice-note-${Date.now()}.${ext}`, { type: resolvedMime })
          onSend({ file, duration: Math.max(1, secondsRef.current), waveform: normalizedWaveform })
        }

        recorder.start(250)
        timerRef.current = setInterval(() => {
          setSeconds((prev) => {
            const next = prev + 1
            secondsRef.current = next
            return next
          })
          if (analyserRef.current && samplesRef.current.length < 40) {
            const data = new Uint8Array(analyserRef.current.frequencyBinCount)
            analyserRef.current.getByteFrequencyData(data)
            const avg = data.reduce((a, b) => a + b, 0) / (data.length || 1)
            samplesRef.current.push(Math.min(1, Math.max(0.2, avg / 160)))
          }
        }, 1000)
      } catch {
        setError('Microphone permission denied')
      }
    }

    startRecording()

    return () => {
      active = false
      clearInterval(timerRef.current)
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        cancelledRef.current = true
        mediaRecorderRef.current.stop()
      }
      streamRef.current?.getTracks().forEach((t) => t.stop())
      audioCtxRef.current?.close().catch(() => {})
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const secondsRef = useRef(0)

  const handleCancel = () => {
    cancelledRef.current = true
    clearInterval(timerRef.current)
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop()
    }
    onCancel()
  }

  const handleFinish = () => {
    cancelledRef.current = false
    clearInterval(timerRef.current)
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop()
    }
  }

  const mm = Math.floor(seconds / 60)
  const ss = String(seconds % 60).padStart(2, '0')

  if (error) {
    return (
      <div className="flex items-center justify-between gap-3 w-full px-4 py-2.5 bg-red-50 dark:bg-red-950/30 rounded-2xl border border-red-200 dark:border-red-900">
        <span className="text-xs font-medium text-red-600 dark:text-red-400">{error}</span>
        <button
          type="button"
          onClick={onCancel}
          className="text-xs font-bold text-gray-600 dark:text-gray-300 hover:underline cursor-pointer"
        >
          Close
        </button>
      </div>
    )
  }

  return (
    <div className="flex items-center justify-between gap-3 w-full px-3.5 py-2 bg-purple-50 dark:bg-purple-950/30 rounded-2xl border border-purple-200 dark:border-purple-900/60">
      <button
        type="button"
        onClick={handleCancel}
        className="p-2 rounded-full text-red-500 hover:bg-red-100 dark:hover:bg-red-950/50 transition-colors cursor-pointer"
        title="Cancel recording"
      >
        <Trash2 className="w-4.5 h-4.5" />
      </button>

      <div className="flex items-center gap-2.5 flex-1">
        <span className="w-2.5 h-2.5 rounded-full bg-red-500 animate-pulse" />
        <span className="text-sm font-bold text-gray-800 dark:text-gray-100 tabular-nums">
          {mm}:{ss}
        </span>
        <span className="text-xs text-purple-600 dark:text-purple-400 font-medium hidden sm:inline">
          Recording voice note...
        </span>
      </div>

      <button
        type="button"
        onClick={handleFinish}
        className="w-10 h-10 rounded-full bg-purple-600 hover:bg-purple-700 text-white flex items-center justify-center shadow-md transition-transform active:scale-95 cursor-pointer"
        title="Send voice note"
      >
        <Send className="w-4.5 h-4.5" />
      </button>
    </div>
  )
}
