import { useState, useRef, useEffect } from 'react'
import { Play, Pause } from 'lucide-react'

const DEFAULT_BARS = [
  0.35, 0.65, 0.5, 0.85, 0.4, 0.75, 0.9, 0.55, 0.7, 0.45,
  0.8, 0.6, 0.95, 0.5, 0.7, 0.4, 0.85, 0.6, 0.5, 0.75,
  0.4, 0.65, 0.55, 0.35,
]

function formatSeconds(sec) {
  const s = Math.max(0, Math.floor(sec || 0))
  const m = Math.floor(s / 60)
  const rem = s % 60
  return `${m}:${String(rem).padStart(2, '0')}`
}

export function VoiceNotePlayer({ src, duration = 0, waveform = [], isOwn = false }) {
  const audioRef = useRef(null)
  const [isPlaying, setIsPlaying] = useState(false)
  const [progress, setProgress] = useState(0)
  const [currentTime, setCurrentTime] = useState(0)
  const [totalDuration, setTotalDuration] = useState(duration || 0)
  const [speed, setSpeed] = useState(1)

  const bars = waveform && waveform.length > 4 ? waveform : DEFAULT_BARS

  useEffect(() => {
    const audio = audioRef.current
    if (!audio) return

    const onTimeUpdate = () => {
      setCurrentTime(audio.currentTime)
      if (audio.duration && Number.isFinite(audio.duration)) {
        setTotalDuration(audio.duration)
        setProgress(audio.currentTime / audio.duration)
      }
    }

    const onLoadedMetadata = () => {
      if (audio.duration && Number.isFinite(audio.duration)) {
        setTotalDuration(audio.duration)
      }
    }

    const onEnded = () => {
      setIsPlaying(false)
      setProgress(0)
      setCurrentTime(0)
    }

    audio.addEventListener('timeupdate', onTimeUpdate)
    audio.addEventListener('loadedmetadata', onLoadedMetadata)
    audio.addEventListener('ended', onEnded)
    return () => {
      audio.removeEventListener('timeupdate', onTimeUpdate)
      audio.removeEventListener('loadedmetadata', onLoadedMetadata)
      audio.removeEventListener('ended', onEnded)
    }
  }, [])

  const togglePlay = () => {
    const audio = audioRef.current
    if (!audio) return
    if (isPlaying) {
      audio.pause()
      setIsPlaying(false)
    } else {
      audio.playbackRate = speed
      audio.play().catch(() => {})
      setIsPlaying(true)
    }
  }

  const cycleSpeed = () => {
    const speeds = [1, 1.5, 2]
    const next = speeds[(speeds.indexOf(speed) + 1) % speeds.length]
    setSpeed(next)
    if (audioRef.current) {
      audioRef.current.playbackRate = next
    }
  }

  const handleSeek = (idx) => {
    const audio = audioRef.current
    if (!audio || !audio.duration || !Number.isFinite(audio.duration)) return
    const ratio = (idx + 0.5) / bars.length
    audio.currentTime = ratio * audio.duration
    setProgress(ratio)
  }

  return (
    <div className="flex items-center gap-2 sm:gap-2.5 min-w-[170px] sm:min-w-[215px] w-full max-w-[240px] sm:max-w-[270px] py-1">
      <audio ref={audioRef} src={src} preload="metadata" />
      <button
        type="button"
        onClick={togglePlay}
        className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 transition-transform active:scale-95 cursor-pointer ${
          isOwn
            ? 'bg-purple-600 text-white hover:bg-purple-700'
            : 'bg-purple-100 dark:bg-purple-900/50 text-purple-700 dark:text-purple-300 hover:bg-purple-200'
        }`}
        aria-label={isPlaying ? 'Pause voice note' : 'Play voice note'}
      >
        {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
      </button>

      <div className="flex-1 flex flex-col gap-1">
        <div className="flex items-center gap-[2px] h-7">
          {bars.map((amp, idx) => {
            const filled = idx / bars.length <= progress
            return (
              <button
                key={idx}
                type="button"
                onClick={() => handleSeek(idx)}
                style={{ height: `${Math.max(20, Math.round(amp * 100))}%` }}
                className={`flex-1 min-w-[3px] rounded-full transition-colors cursor-pointer ${
                  filled
                    ? 'bg-purple-600 dark:bg-purple-400'
                    : isOwn
                      ? 'bg-purple-300/70 dark:bg-purple-700'
                      : 'bg-gray-300 dark:bg-gray-600'
                }`}
              />
            )
          })}
        </div>
        <div className="flex items-center justify-between text-[10px] font-medium text-gray-500 dark:text-gray-400">
          <span>{formatSeconds(isPlaying ? currentTime : totalDuration)}</span>
          <button
            type="button"
            onClick={cycleSpeed}
            className="px-1.5 py-0.5 rounded-md bg-black/5 dark:bg-white/10 font-bold hover:bg-black/10 cursor-pointer"
          >
            {speed}x
          </button>
        </div>
      </div>
    </div>
  )
}
