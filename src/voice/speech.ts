import { useEffect, useRef, useState } from 'react'
import type { Locale } from '../i18n'
import { voiceOptions } from './voicePreference'

export type VoiceEdgeRequest =
  | { action: 'extract'; text: string; language: Locale; consent: true; referenceDate?: string }
  | { action: 'transcribe'; audioBase64: string; mimeType: string; language: Locale; consent: true }
  | { action: 'speak'; text: string; language: Locale; consent: true; style?: 'warm' | 'deeper' }

export type VoiceEdge = (body: VoiceEdgeRequest) => Promise<unknown>
export type VoiceError = 'consentRequired' | 'unavailable' | 'denied' | 'noSpeech' | 'networkError'
type CaptureState = 'ready' | 'starting' | 'listening' | 'processing'

interface Result {
  readonly isFinal: boolean
  readonly length: number
  [index: number]: { transcript: string; confidence: number }
}

interface Recognition extends EventTarget {
  lang: string
  interimResults: boolean
  continuous: boolean
  maxAlternatives: number
  processLocally?: boolean
  onstart: (() => void) | null
  onend: (() => void) | null
  onerror: ((event: { error: string }) => void) | null
  onresult: ((event: { results: ArrayLike<Result> }) => void) | null
  start(): void
  stop(): void
  abort(): void
}

interface RecognitionConstructor {
  new (): Recognition
  available?: (options: { langs: string[]; processLocally: boolean }) => Promise<string>
}

function browserSpeech() {
  const w = window as typeof window & { SpeechRecognition?: RecognitionConstructor; webkitSpeechRecognition?: RecognitionConstructor }
  return w.SpeechRecognition ?? w.webkitSpeechRecognition
}

function object(value: unknown): Record<string, unknown> | undefined {
  if (value && typeof value === 'object') return value as Record<string, unknown>
}

function toBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const file = new FileReader()
    file.onload = () => resolve(String(file.result).split(',')[1] ?? '')
    file.onerror = () => reject(file.error)
    file.readAsDataURL(blob)
  })
}

export interface VoiceCaptureResult {
  text: string
  confidence: number | null
  alternatives?: string[]
  queuedAudio?: Blob
}

export async function transcribe(audio: Blob, locale: Locale, edge: VoiceEdge): Promise<VoiceCaptureResult> {
  const result = object(await edge({
    action: 'transcribe', audioBase64: await toBase64(audio),
    mimeType: audio.type.split(';')[0], language: locale, consent: true,
  }))
  if (typeof result?.transcript !== 'string' || !result.transcript.trim() || result.transcript.trim().length > 600) throw new Error('Invalid transcript')
  const confidence = typeof result.confidence === 'number' && result.confidence >= 0 && result.confidence <= 1 ? result.confidence : null
  return { text: result.transcript.trim(), confidence }
}

interface CaptureOptions {
  locale: Locale
  consent: boolean
  edge?: VoiceEdge
  allowOfflineRecording?: boolean
  onResult: (result: VoiceCaptureResult) => void
}

interface CaptureSession {
  release?: () => void
  finish?: () => void
  timer?: number
}

export function useVoiceCapture(options: CaptureOptions) {
  const optionsRef = useRef(options)
  optionsRef.current = options
  const session = useRef<CaptureSession | null>(null)
  const preferBrowser = useRef(false)
  const [status, setStatus] = useState<CaptureState>('ready')
  const [transcript, setTranscript] = useState('')
  const [error, setError] = useState<VoiceError | null>(null)

  function release() {
    const active = session.current
    session.current = null
    if (active?.timer) window.clearTimeout(active.timer)
    active?.release?.()
  }
  useEffect(() => release, [])

  function cancel() {
    release()
    setTranscript('')
    setError(null)
    setStatus('ready')
  }

  async function start() {
    if (session.current) return
    const { locale, edge, allowOfflineRecording, consent } = optionsRef.current
    const current: CaptureSession = {}
    session.current = current
    stopSpeech()
    setError(null)
    setTranscript('')
    setStatus('starting')
    const finish = (result?: VoiceCaptureResult, problem?: VoiceError) => {
      if (session.current !== current) return
      release()
      setStatus('ready')
      if (problem) setError(problem)
      if (result) optionsRef.current.onResult(result)
    }
    const ready = (callback: () => void) => {
      current.finish = callback
      current.timer = window.setTimeout(callback, 28_000)
      setStatus('listening')
      navigator.vibrate?.(35)
    }
    const enabled = window.isSecureContext !== false
    if (!enabled) return finish(undefined, 'unavailable')
    const Recognition = browserSpeech()
    const online = navigator.onLine
    const localAvailable = await Recognition?.available?.({ langs: [locale], processLocally: true }).then(
      availability => availability === 'available',
      () => false,
    )
    if (session.current !== current) return

    if (!localAvailable && ((consent && edge && online && (!Recognition || !preferBrowser.current)) || (!online && allowOfflineRecording))) {
      if (typeof MediaRecorder === 'undefined' || !navigator.mediaDevices?.getUserMedia) return finish(undefined, 'unavailable')
      let stream: MediaStream | undefined
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 } })
        const stopTracks = () => stream?.getTracks().forEach(track => track.stop())
        if (session.current !== current) return stopTracks()
        const mimeType = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'].find(type => MediaRecorder.isTypeSupported(type))
        const recorder = new MediaRecorder(stream, { ...(mimeType ? { mimeType } : {}), audioBitsPerSecond: 64_000 })
        const chunks: Blob[] = []
        current.release = () => {
          if (recorder.state !== 'inactive') recorder.stop()
          stopTracks()
        }
        recorder.ondataavailable = event => {
          if (event.data.size) chunks.push(event.data)
        }
        recorder.onerror = () => finish(undefined, 'unavailable')
        recorder.onstop = async () => {
          stopTracks()
          if (session.current !== current) return
          if (current.timer) window.clearTimeout(current.timer)
          const audio = new Blob(chunks, { type: recorder.mimeType })
          if (!audio.size) return finish(undefined, 'noSpeech')
          if ((!navigator.onLine || !edge) && allowOfflineRecording) {
            return finish({ text: '', confidence: null, queuedAudio: audio })
          }
          if (!edge || !navigator.onLine) return finish(undefined, 'networkError')
          try {
            finish(await transcribe(audio, locale, edge))
          } catch {
            preferBrowser.current = true
            if (!navigator.onLine && allowOfflineRecording) finish({ text: '', confidence: null, queuedAudio: audio })
            else finish(undefined, 'networkError')
          }
        }
        recorder.start()
        ready(() => {
          if (recorder.state === 'inactive') return
          setStatus('processing')
          recorder.stop()
        })
      } catch (cause) {
        stream?.getTracks().forEach(track => track.stop())
        finish(undefined, cause instanceof DOMException && ['NotAllowedError', 'SecurityError'].includes(cause.name) ? 'denied' : 'unavailable')
      }
      return
    }

    if (!localAvailable && !consent) return finish(undefined, 'consentRequired')
    if (!Recognition) return finish(undefined, 'unavailable')
    if (!localAvailable && !online) return finish(undefined, 'networkError')
    try {
      const recognizer = new Recognition()
      recognizer.lang = locale
      recognizer.interimResults = true
      recognizer.continuous = false
      recognizer.maxAlternatives = 3
      if (localAvailable) recognizer.processLocally = true
      let final: VoiceCaptureResult | undefined
      current.release = () => {
        recognizer.onresult = recognizer.onend = recognizer.onstart = recognizer.onerror = null
        recognizer.abort()
      }
      recognizer.onstart = () => ready(() => {
        setStatus('processing')
        recognizer.stop()
      })
      recognizer.onresult = ({ results }) => {
        setTranscript(Array.from(results, item => item[0].transcript).join(' ').trim())
        const item = Array.from(results).filter(result => result.isFinal).at(-1)
        if (!item || !item[0].transcript.trim()) return
        if (item[0].transcript.trim().length > 600) {
          finish(undefined, 'noSpeech')
          return
        }
        const score = item[0].confidence
        final = {
          text: item[0].transcript.trim(),
          confidence: Number.isFinite(score) && score >= 0 && score <= 1 ? score : null,
          alternatives: Array.from(item).slice(1).map(other => other.transcript).filter(Boolean),
        }
      }
      recognizer.onerror = ({ error: reason }) => finish(undefined, reason === 'not-allowed' || reason === 'service-not-allowed'
        ? 'denied' : reason === 'no-speech' || reason === 'aborted' ? 'noSpeech' : 'networkError')
      recognizer.onend = () => final ? finish(final) : finish(undefined, 'noSpeech')
      recognizer.start()
    } catch {
      finish(undefined, 'unavailable')
    }
  }

  return {
    start, finish: () => session.current?.finish?.(), cancel,
    active: status === 'starting' || status === 'listening', status, transcript, error,
  }
}

interface SpeakOptions {
  edge?: VoiceEdge
  consent?: boolean
  voice?: string
  onStart?: () => void
  onEnd?: () => void
  onError?: () => void
  onFallback?: () => void
}

let pendingPlayback: (() => void) | undefined
let removeVoiceListener: (() => void) | undefined
let playing: HTMLAudioElement | null = null
let playbackVersion = 0

export function stopSpeech() {
  playbackVersion++
  if (playing) {
    playing.pause()
    playing.removeAttribute('src')
    playing = null
  }
  removeVoiceListener?.()
  removeVoiceListener = undefined
  pendingPlayback?.()
  pendingPlayback = undefined
  if ('speechSynthesis' in window) window.speechSynthesis.cancel()
}

export function speak(text: string, locale: Locale, options: SpeakOptions = {}) {
  if (!text.trim()) return
  stopSpeech()
  const version = playbackVersion
  const done = (error = false) => {
    if (version !== playbackVersion) return
    if (error) options.onError?.()
    options.onEnd?.()
    pendingPlayback = undefined
  }
  pendingPlayback = options.onEnd
  const synthesis = 'speechSynthesis' in window ? window.speechSynthesis : undefined
  const deviceVoice = options.voice?.startsWith('device:')
  const browserSpeak = (waitForVoices = true, fallback = false) => {
    if (version !== playbackVersion) return
    if (!synthesis) return done(true)
    const installed = synthesis.getVoices()
    if (!installed.length && waitForVoices) {
      const tryAgain = () => {
        removeVoiceListener?.()
        removeVoiceListener = undefined
        browserSpeak(false, fallback)
      }
      const timer = window.setTimeout(tryAgain, 800)
      synthesis.addEventListener('voiceschanged', tryAgain, { once: true })
      removeVoiceListener = () => {
        window.clearTimeout(timer)
        synthesis.removeEventListener('voiceschanged', tryAgain)
      }
      return
    }
    const voices = voiceOptions(installed, locale, !!options.consent && navigator.onLine)
    const selected = deviceVoice ? voices.find(voice => `device:${voice.voiceURI}` === options.voice) : undefined
    const voice = selected ?? voices[0]
    if (!voice) return done(true)
    const utterance = new SpeechSynthesisUtterance(text)
    utterance.voice = voice
    utterance.lang = voice.lang
    utterance.rate = 0.94
    if (!selected) utterance.pitch = 1.05
    utterance.onstart = () => {
      if (version !== playbackVersion) return
      if (fallback) options.onFallback?.()
      options.onStart?.()
    }
    utterance.onend = () => done()
    utterance.onerror = () => done(true)
    synthesis.speak(utterance)
  }
  if (!options.edge || !options.consent || !navigator.onLine || deviceVoice) {
    browserSpeak()
    return
  }
  const useFallback = () => browserSpeak(true, true)
  void options.edge({ action: 'speak', text: text.slice(0, 1200), language: locale, consent: true, style: options.voice === 'deeper' ? 'deeper' : 'warm' })
    .then(value => {
      if (version !== playbackVersion) return
      const result = object(value)
      if (!result || typeof result.audioBase64 !== 'string' || typeof result.mimeType !== 'string'
        || !/^audio\/(?:mpeg|mp3|wav|x-wav|ogg|webm|mp4)$/.test(result.mimeType)) return useFallback()
      const audio = new Audio(`data:${result.mimeType};base64,${result.audioBase64}`)
      playing = audio
      audio.onplaying = () => version === playbackVersion && options.onStart?.()
      audio.onended = () => { if (playing === audio) playing = null; done() }
      const fallbackAudio = () => {
        if (playing !== audio) return
        playing = null
        useFallback()
      }
      audio.onerror = fallbackAudio
      return audio.play().catch(fallbackAudio)
    })
    .catch(useFallback)
}
