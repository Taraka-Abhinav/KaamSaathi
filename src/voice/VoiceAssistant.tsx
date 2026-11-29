import { useEffect, useId, useRef, useState } from 'react'
import type { CSSProperties, FormEvent } from 'react'
import { AudioLines, Check, Mic, Send, Square, Trash2, Volume2, X } from 'lucide-react'
import type { Locale } from '../i18n'
import { nextRequest, voiceCopy } from '../i18n/voice'
import { extractDate, parseChoice, parseIntent, validateIntent } from './intent'
import type { VoiceIntent } from './intent'
import { extractMoney } from './numbers'
import { deleteRecording, listRecordings, saveRecording } from './queue'
import type { QueuedRecording } from './queue'
import { speak, stopSpeech, transcribe, useVoiceCapture } from './speech'
import type { VoiceCaptureResult, VoiceEdge } from './speech'
import { preferredVoice, saveSpeechConsent, speechConsent } from './voicePreference'
import './voice.css'

export interface VoiceReply {
  message: string
  next?: 'confirm' | 'clarify'
  continuation?: (reply: string) => Promise<VoiceReply>
  commit?: () => Promise<string>
  action?: { label: string; run: () => void }
  language?: Locale
}

interface VoiceAssistantProps {
  locale: Locale
  resolve: (intent: VoiceIntent, previous?: VoiceIntent) => Promise<VoiceReply>
  scope?: string
  initialText?: string
  autoStart?: boolean
  playback?: boolean
  edge?: VoiceEdge
  consent?: boolean
  onConsentChange?: (allowed: boolean) => void
}

interface Message {
  id: number
  speaker: 'you' | 'assistant'
  text: string
}

function ambiguousSpeech(result: VoiceCaptureResult, locale: Locale) {
  if (result.confidence !== null && result.confidence > 0 && result.confidence < 0.45) return true
  const best = parseIntent(result.text, locale).data
  const bestChoice = parseChoice(result.text, locale)
  const bestAmount = extractMoney(result.text)
  return result.alternatives?.some(alternative => {
    const other = parseIntent(alternative, locale).data
    const otherChoice = parseChoice(alternative, locale)
    const otherAmount = extractMoney(alternative)
    if (bestChoice !== null && otherChoice !== null && bestChoice !== otherChoice) return true
    if (bestAmount !== undefined && otherAmount !== undefined && bestAmount !== otherAmount) return true
    return (['baseWagePaise', 'receivedPaise', 'amountPaise', 'overtimeRatePaise'] as const).some(field => {
      return best[field] !== undefined && other[field] !== undefined && best[field] !== other[field]
    })
  })
}

export function VoiceAssistant({ locale, resolve, scope = 'guest', initialText = '', autoStart, playback = true, edge, consent, onConsentChange }: VoiceAssistantProps) {
  const copy = voiceCopy(locale)
  const uid = useId()
  const log = useRef<HTMLOListElement>(null)
  const sequence = useRef(0)
  const attempt = useRef(0)
  const busy = useRef(false)
  const mounted = useRef(true)
  const [text, setText] = useState(initialText)
  const [localConsent, setLocalConsent] = useState(() => speechConsent(scope))
  const [queueConsent, setQueueConsent] = useState(false)
  const [recordings, setRecordings] = useState<QueuedRecording[]>([])
  const [online, setOnline] = useState(navigator.onLine)
  const [reply, setReply] = useState<VoiceReply>()
  const [messages, setMessages] = useState<Message[]>([])
  const [deferred, setDeferred] = useState<string[]>([])
  const [processing, setProcessing] = useState(false)
  const [speaking, setSpeaking] = useState(false)
  const [saved, setSaved] = useState(false)
  const [problem, setProblem] = useState('')
  const [notice, setNotice] = useState('')
  const sessionAllowed = consent ?? localConsent
  const lastReply = messages.filter(message => message.speaker === 'assistant').at(-1)?.text ?? copy.dashboardPrompt
  const allowQueue = !!edge && sessionAllowed && queueConsent
  const previousIntent = useRef<VoiceIntent | undefined>(undefined)
  const latestRequest = useRef({ working: false, queued: false, draft: '' })

  const mic = useVoiceCapture({ locale, consent: sessionAllowed, edge, allowOfflineRecording: allowQueue, onResult: captureResult })

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      attempt.current++
      stopSpeech()
    }
  }, [])
  useEffect(() => {
    if (initialText) setText(initialText)
  }, [initialText])
  useEffect(() => {
    if (autoStart) void mic.start()
  }, [autoStart])
  useEffect(() => {
    const update = () => setOnline(navigator.onLine)
    window.addEventListener('online', update)
    window.addEventListener('offline', update)
    return () => {
      window.removeEventListener('online', update)
      window.removeEventListener('offline', update)
    }
  }, [])
  useEffect(() => {
    let active = true
    void listRecordings(scope).then(items => active && setRecordings(items)).catch(() => undefined)
    return () => { active = false }
  }, [scope])
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight
  }, [messages])

  const blocking = processing || mic.status === 'processing'
  latestRequest.current = { working: blocking || mic.active || !!reply?.next, queued: !!recordings.length, draft: text }
  useEffect(() => {
    if (!online || !edge || !sessionAllowed || !recordings[0]) return
    if (latestRequest.current.working || latestRequest.current.draft || !latestRequest.current.queued) return
    // Defer by one task so a navigation or a Strict Mode remount can cancel the request.
    const timer = window.setTimeout(() => {
      if (!latestRequest.current.working && !latestRequest.current.draft) void processRecording(recordings[0])
    }, 1)
    return () => window.clearTimeout(timer)
  }, [online, edge, sessionAllowed, recordings])

  function changeConsent(allowed: boolean) {
    onConsentChange?.(allowed)
    setLocalConsent(allowed)
    saveSpeechConsent(scope, allowed)
    if (!allowed) {
      mic.cancel()
      stopSpeech()
      setQueueConsent(false)
    }
  }

  function post(speaker: Message['speaker'], content: string) {
    setMessages(items => [...items.slice(-39), { speaker, text: content, id: ++sequence.current }])
  }

  function say(message: string, explicit = false, language = locale) {
    if (!playback && !explicit) return
    speak(message, language, {
      edge, consent: sessionAllowed, voice: preferredVoice(scope, language), onStart: () => setSpeaking(true), onEnd: () => setSpeaking(false),
      onError: explicit ? () => setProblem(copy.playbackUnavailable) : undefined,
    })
  }

  function respond(response: VoiceReply) {
    setReply(response.commit ? { ...response, next: 'confirm' } : response)
    post('assistant', response.message)
    say(response.message, false, response.language)
  }

  function cancel() {
    if (busy.current) return
    mic.cancel()
    stopSpeech()
    setReply(undefined)
    setProblem('')
    setNotice('')
    setDeferred([])
    setSaved(false)
    previousIntent.current = undefined
    respond({ message: copy.canceled })
  }

  function startRequest() {
    if (busy.current) return
    setNotice('')
    setProblem('')
    setSaved(false)
    busy.current = true
    setProcessing(true)
    return ++attempt.current
  }

  function finishRequest(request: number) {
    if (attempt.current === request && mounted.current) {
      busy.current = false
      setProcessing(false)
    }
  }

  async function confirm() {
    if (!reply?.commit || reply.next !== 'confirm') return
    const request = startRequest()
    if (!request) return
    stopSpeech()
    try {
      const result = await reply.commit()
      if (attempt.current !== request || !mounted.current) return
      setSaved(true)
      navigator.vibrate?.([35, 70, 35])
      respond({ message: result })
    } catch {
      if (mounted.current && attempt.current === request) {
        setReply(undefined)
        setProblem(copy.commandError)
      }
    } finally {
      finishRequest(request)
    }
  }

  async function handleMessage(content: string, captured?: VoiceCaptureResult) {
    const command = content.trim()
    if (!command || busy.current) return
    if (captured && ambiguousSpeech(captured, locale)) {
      setProblem(copy.uncertain)
      say(copy.uncertain)
      return
    }
    stopSpeech()
    const choice = parseChoice(command, locale)
    post('you', command)
    if (choice === false) {
      cancel()
      return
    }
    if (reply?.next === 'confirm') {
      if (choice === true) void confirm()
      else {
        post('assistant', copy.confirmPrompt)
        say(copy.confirmPrompt)
      }
      return
    }
    const request = startRequest()
    if (!request) return
    try {
      if (reply?.next === 'clarify' && reply.continuation) {
        const response = await reply.continuation(command)
        if (mounted.current && attempt.current === request) respond(response)
        return
      }
      const pieces = command.split(/(?:\s+and then\s+|;\s*|\s+और फिर\s+|\s+आणि मग\s+|\s+తర్వాత\s+|\s+பிறகு\s+|\s+তারপর\s+)/iu).filter(Boolean)
      const chained = pieces.length > 1 && pieces.slice(1).every(piece => parseIntent(piece, locale).intent !== 'UNKNOWN_INTENT')
      if (chained) {
        setDeferred(current => [...pieces.slice(1, 5), ...current].slice(0, 5))
      }
      const primary = chained ? pieces[0] : command
      let intent = parseIntent(primary, locale, undefined, captured?.confidence ?? null)
      if (captured && edge && online && sessionAllowed && intent.intent === 'UNKNOWN_INTENT') {
        try {
          const extracted = validateIntent(await edge({ action: 'extract', text: primary, language: locale, consent: true, referenceDate: extractDate('today') }))
          if (extracted) intent = { ...extracted, confidence: extracted.confidence ?? captured.confidence }
        } catch { /* the local interpretation remains available */ }
      }
      if (!mounted.current || attempt.current !== request) return
      const response = await resolve(intent, previousIntent.current)
      if (mounted.current && attempt.current === request) {
        previousIntent.current = intent
        respond(response)
      }
    } catch {
      if (mounted.current && attempt.current === request) setProblem(copy.commandError)
    } finally {
      finishRequest(request)
    }
  }

  async function captureResult(result: VoiceCaptureResult) {
    if (!mounted.current) return
    if (!result.queuedAudio) {
      void handleMessage(result.text, result)
      return
    }
    const request = startRequest()
    if (!request) return
    try {
      await saveRecording(scope, locale, result.queuedAudio)
      const items = await listRecordings(scope)
      if (!mounted.current || attempt.current !== request) return
      setRecordings(items)
      setNotice(copy.queueStored)
    } catch {
      if (mounted.current && attempt.current === request) setProblem(copy.queueError)
    } finally {
      finishRequest(request)
    }
  }

  async function processRecording(item: QueuedRecording) {
    if (!edge || !online || !sessionAllowed) {
      setProblem(copy.queueMissing)
      return
    }
    const request = startRequest()
    if (!request) return
    try {
      const result = await transcribe(item.audio, item.locale, edge)
      if (!mounted.current || attempt.current !== request) return
      setText(result.text)
      setNotice(copy.queuedReview)
      await deleteRecording(scope, item.id)
      if (mounted.current) setRecordings(items => items.filter(recording => recording.id !== item.id))
    } catch {
      if (mounted.current && attempt.current === request) setProblem(copy.networkError)
    } finally {
      finishRequest(request)
    }
  }

  async function removeRecording(item: QueuedRecording) {
    try {
      await deleteRecording(scope, item.id)
      if (mounted.current) setRecordings(items => items.filter(recording => recording.id !== item.id))
    } catch {
      if (mounted.current) setProblem(copy.queueError)
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!text.trim() || blocking || mic.active) return
    mic.cancel()
    void handleMessage(text)
    setText('')
  }

  const showState = mic.status !== 'ready' ? copy[mic.status] : processing ? copy.processing : speaking ? copy.speaking
    : reply?.next === 'confirm' ? copy.confirmation : reply?.next === 'clarify' ? copy.clarifying : saved ? copy.success : copy.ready
  const examples = [copy.exampleWork, copy.examplePending, copy.examplePayment, copy.exampleReport]

  return <section className="voice-screen" aria-labelledby={`${uid}-title`}>
    <header className="voice-screen-header">
      <h1 id={`${uid}-title`}>{copy.title}</h1>
      {!online && <span className="voice-offline">{copy.offline}</span>}
    </header>
    <div className="voice-layout">
      <div className="voice-input-panel">
        <h2>{copy.subtitle}</h2>
        <button type="button" className={`voice-orb${mic.status === 'listening' ? ' recording' : ''}`}
          aria-label={mic.active ? copy.stop : copy.start}
          disabled={blocking || mic.status === 'starting'}
          onClick={() => mic.active ? mic.finish() : void mic.start()}>
          {mic.active ? <Square size={32} aria-hidden="true" /> : <Mic size={39} aria-hidden="true" />}
        </button>
        <p className="voice-state" role="status">{showState}</p>
        <div className={`voice-wave${mic.status === 'listening' ? ' moving' : ''}`} aria-hidden="true">
          {Array.from({ length: 9 }, (_, index) => <i key={index} style={{ '--bar': index } as CSSProperties} />)}
        </div>
        {mic.active && mic.transcript && <p className="voice-live-text">{mic.transcript}</p>}
        {mic.status !== 'ready' && <button type="button" className="voice-btn" onClick={mic.cancel}><X size={17} aria-hidden="true" />{copy.cancel}</button>}
        <label className="voice-check">
          <input type="checkbox" checked={sessionAllowed} disabled={blocking} onChange={event => changeConsent(event.target.checked)} aria-describedby={`${uid}-consent`} />
          <span>{copy.consent}</span>
        </label>
        <p className="voice-small" id={`${uid}-consent`}>{copy.consentHelp}</p>
        {!online && edge && sessionAllowed && <label className="voice-check">
          <input type="checkbox" checked={queueConsent} disabled={mic.active || blocking} onChange={event => setQueueConsent(event.target.checked)} />
          <span>{copy.queueConsent}</span>
        </label>}
      </div>
      <div className="voice-chat">
        <ol ref={log} className="voice-log" aria-label={copy.title} aria-live="polite" aria-relevant="additions text">
          <li className="voice-bubble assistant"><span><AudioLines size={16} aria-hidden="true" />{copy.assistant}</span><p>{copy.dashboardPrompt}</p></li>
          {messages.map(item => <li key={item.id} className={`voice-bubble ${item.speaker}`}>
            <span>{item.speaker === 'you' ? copy.you : copy.assistant}</span><p>{item.text}</p>
          </li>)}
        </ol>
        {reply?.next && <div className="voice-actions">
          {reply.next === 'confirm' && <button type="button" className="voice-btn primary" disabled={blocking || mic.active} onClick={() => void confirm()}><Check size={18} aria-hidden="true" />{copy.confirm}</button>}
          <button type="button" className="voice-btn" disabled={blocking} onClick={cancel}>{copy.cancel}</button>
        </div>}
        {!!deferred.length && !reply?.next && <div className="voice-actions">
          <button type="button" className="voice-btn" disabled={blocking || mic.active} onClick={() => {
            setDeferred(items => items.slice(1))
            void handleMessage(deferred[0])
          }}>{nextRequest(locale)}</button>
        </div>}
        <div className="voice-actions">
          <button type="button" className="voice-btn replay" disabled={mic.active || blocking} onClick={() => speaking ? stopSpeech() : say(lastReply, true)}>
            {speaking ? <Square size={16} aria-hidden="true" /> : <Volume2 size={18} aria-hidden="true" />}{speaking ? copy.stopSpeech : copy.replay}
          </button>
          {reply?.action && <button type="button" disabled={blocking || mic.active} className="voice-btn" onClick={reply.action.run}>{reply.action.label}</button>}
        </div>
        {(problem || mic.error) && <p className="voice-problem" role="alert">{problem || (mic.error && copy[mic.error])}</p>}
        {notice && <p className="voice-small voice-notice" role="status">{notice}</p>}
        {!messages.length && <div className="voice-examples">{examples.map(example =>
          <button type="button" className="voice-btn" key={example} onClick={() => void handleMessage(example)} disabled={blocking || mic.active}>{example}</button>)}</div>}
        <form className="voice-composer" onSubmit={submit}>
          <label className="voice-visually-hidden" htmlFor={`${uid}-message`}>{copy.message}</label>
          <input id={`${uid}-message`} type="text" value={text} onChange={event => setText(event.target.value)}
            placeholder={copy.message} maxLength={600} autoComplete="off" disabled={blocking || mic.active} />
          <button type="submit" className="voice-btn primary send" aria-label={copy.send} disabled={!text.trim() || blocking || mic.active}><Send size={20} aria-hidden="true" /></button>
        </form>
      </div>
    </div>
    {!!recordings.length && <section className="voice-queue" aria-labelledby={`${uid}-queue`}>
      <h2 id={`${uid}-queue`}>{copy.queueTitle}</h2>
      {(!online || !edge || !sessionAllowed) && <p>{sessionAllowed ? copy.queueMissing : copy.consentRequired}</p>}
      <ul>{recordings.map((item) => <li key={item.id}>
        <time dateTime={new Date(item.createdAt).toISOString()}>{new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' }).format(item.createdAt)}</time>
        <div>
          <button type="button" className="voice-btn" disabled={blocking || mic.active || !online || !edge || !sessionAllowed || !!reply?.next || !!text.trim()} onClick={() => void processRecording(item)}>{copy.queueProcess}</button>
          <button type="button" className="voice-btn" aria-label={copy.queueDelete} disabled={blocking} onClick={() => void removeRecording(item)}><Trash2 size={17} aria-hidden="true" /></button>
        </div>
      </li>)}</ul>
    </section>}
  </section>
}
