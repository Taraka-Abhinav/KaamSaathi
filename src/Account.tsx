import { useState } from 'react'
import type { FormEvent } from 'react'
import { ArrowLeft, ArrowRight, Check, Download, Globe2, Mic, Play, Plus, Volume2 } from 'lucide-react'
import { cloud, cloudConfigured } from './cloud'
import { locales } from './i18n'
import type { Locale } from './i18n'
import { voiceCopy } from './i18n/voice'
import { id, paise, validHours, validPaise } from './ledger'
import type { Ledger, Profile } from './ledger'
import type { Key, Translate } from './strings'
import { Brand, ConfirmDialog, EmployerSelect, ErrorText, Field, Heading, Language, Section, errText, m } from './ui'
import type { Page } from './ui'
import { extractHours, extractMoney, selectLanguage, speak, stopSpeech, useVoiceCapture } from './voice'
import type { VoiceEdge } from './voice'
import { VoiceSettings, voiceSettingsTitle } from './voice/VoiceSettings'
import { exportLedger } from './exports'
import type { Store } from './store'

const fields = [
  { key: 'name', label: 'name', question: 'askName', required: true },
  { key: 'occupation', label: 'occupation', question: 'askOccupation', required: false },
  { key: 'dailyWage', label: 'dailyWage', question: 'askWage', required: true },
  { key: 'employer', label: 'employer', question: 'askEmployer', required: false },
  { key: 'standardHours', label: 'hours', question: 'askHours', required: true },
  { key: 'overtimeRate', label: 'rate', question: 'askRate', required: false },
] as const
type OnboardingField = (typeof fields)[number]['key']

export function Welcome({ t, locale, choose, demo, begin, guest, stage, signedIn, save, reset }: {
  t: Translate; locale: Locale; choose: (locale: Locale) => void; demo: () => Promise<void>
  begin: () => void; guest: () => void; stage: 'language' | 'access' | 'profile'; signedIn: boolean
  save: (profile: Profile, employer: string) => Promise<void>; reset: () => void
}) {
  const [step, setStep] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [consent, setConsent] = useState(false)
  const speechCopy = voiceCopy(locale)
  const [values, setValues] = useState<Record<OnboardingField, string>>({ name: '', occupation: '', dailyWage: '', employer: '', standardHours: '8', overtimeRate: '' })
  const field = fields[step]
  const chooseLanguage = (value: Locale) => { choose(value); begin() }
  const capture = useVoiceCapture({ locale, consent, onResult: ({ text }) => {
    if (stage === 'language') {
      const language = selectLanguage(text)
      if (language) chooseLanguage(language); else setError(t('languageHint'))
    } else if (field) {
      const amount = field.key === 'dailyWage' || field.key === 'overtimeRate' ? extractMoney(text) : null
      const spokenHours = field.key === 'standardHours' ? extractHours(text) : null
      const numeric = field.key === 'dailyWage' || field.key === 'overtimeRate' || field.key === 'standardHours'
      const result = typeof amount === 'number' ? String(amount / 100) : typeof spokenHours === 'number' ? String(spokenHours) : numeric ? undefined : text
      if (result) setValues((old) => ({ ...old, [field.key]: result })); else setError(t('failed'))
    }
  } })
  const listening = capture.active
  const recording = () => { setError(''); stopSpeech(); if (listening) capture.finish(); else void capture.start() }
  const message = error || (capture.error ? speechCopy[capture.error] : '')
  const allowSpeech = <><label className="check-field"><input type="checkbox" checked={consent} onChange={(event) => { capture.cancel(); setConsent(event.target.checked) }} />{speechCopy.consent}</label><p className="muted">{speechCopy.consentHelp}</p></>
  const profile: Profile = { name: values.name.trim(), occupation: values.occupation.trim(), dailyWage: paise(values.dailyWage),
    employerId: null, language: locale, standardHours: Number(values.standardHours), overtimeRate: paise(values.overtimeRate), playback: true, notifications: false }
  return <main className="welcome-shell">
    <div className="welcome-intro"><Brand /><div className="welcome-brand-mark" aria-hidden="true"><img src="/icon.svg" width="128" height="128" alt="" /></div><h1>{t('welcome')}</h1><p>{t('tagline')}</p></div>
    <div className="welcome-panel">
      {stage === 'language' && <>
        <header><h2>{t('chooseLanguage')}</h2><p>{t('languageHint')}</p></header>
        <div className="onboard-voice"><button type="button" className="btn secondary" onClick={recording}><Mic size={19} aria-hidden="true" />{t(listening ? 'done' : 'tapSpeak')}</button>
          <button type="button" className="icon-btn" aria-label={t('tutorial')} onClick={() => { capture.cancel(); speak(t('chooseLanguage'), locale, { consent, onError: () => setError(speechCopy.playbackUnavailable) }) }}><Volume2 size={21} aria-hidden="true" /></button></div>
        {capture.transcript && <p role="status">{capture.transcript}</p>}
        {allowSpeech}
        <div className="language-cards">{locales.map((item) => <button lang={item.id} type="button" className="language-tile" key={item.id} onClick={() => chooseLanguage(item.id)}><Globe2 size={19} aria-hidden="true" />{item.name}<ArrowRight size={17} aria-hidden="true" /></button>)}</div>
        <ErrorText>{message}</ErrorText>
        <div className="actions"><button className="btn primary" onClick={begin}>{t('start')}<ArrowRight size={18} aria-hidden="true" /></button>
          <button className="btn secondary" disabled={busy} onClick={async () => { setBusy(true); try { await demo() } catch { setError(t('failed')) } finally { setBusy(false) } }}><Play size={17} aria-hidden="true" />{t('demo')}</button></div>
      </>}
      {stage === 'access' && <>
        <button className="link-btn back-link" onClick={() => { setError(''); reset() }}><ArrowLeft size={17} aria-hidden="true" />{t('back')}</button>
        <h2>{t('start')}</h2>{cloudConfigured && !signedIn && <Auth t={t} />}
        {!cloudConfigured && <p className="muted">{t('cloudUnavailable')}</p>}
        <button className="btn primary" onClick={guest}>{t(signedIn ? 'next' : 'guest')}<ArrowRight size={18} aria-hidden="true" /></button>
      </>}
      {stage === 'profile' && (field ? <>
        <button className="link-btn back-link" onClick={() => { capture.cancel(); setError(''); if (step) setStep(step - 1); else reset() }}><ArrowLeft size={17} aria-hidden="true" />{t('back')}</button>
        <div className="setup-progress" aria-hidden="true">{fields.map((item, position) => <span className={position <= step ? 'filled' : ''} key={item.key} />)}</div>
        <h2>{t(field.question)}</h2>
        <div className="onboard-voice"><button className="btn secondary" onClick={recording}><Mic size={19} aria-hidden="true" />{t(listening ? 'done' : 'tapSpeak')}</button>
          <button className="icon-btn" aria-label={t('tutorial')} onClick={() => { capture.cancel(); speak(t(field.question), locale, { consent, onError: () => setError(speechCopy.playbackUnavailable) }) }}><Volume2 size={21} aria-hidden="true" /></button></div>
        {allowSpeech}
        <form key={field.key} onSubmit={(event) => {
          event.preventDefault(); capture.cancel()
          if (field.required && !values[field.key].trim()) { setError(t('failed')); return }
          setError(''); setStep(step + 1)
        }}>
          <Field label={t(field.label)} required={field.required} maxLength={120}
            type={step === 2 || step > 3 ? 'number' : 'text'} step=".01" min={step === 4 ? '.01' : '0'}
            max={step === 4 ? '24' : '99999999.99'} value={values[field.key]}
            onChange={(e) => setValues({ ...values, [field.key]: e.target.value })} />
          <ErrorText>{message}</ErrorText><button className="btn primary" type="submit">{t('next')}<ArrowRight size={18} aria-hidden="true" /></button>
        </form>
      </> : <>
        <button className="link-btn back-link" onClick={() => { setStep(step - 1); setError('') }}><ArrowLeft size={17} aria-hidden="true" />{t('back')}</button>
        <h2>{t('reviewProfile')}</h2>
        <dl className="setup-review">{fields.map((item) => <div key={item.key}><dt>{t(item.label)}</dt><dd>{item.key === 'dailyWage' || item.key === 'overtimeRate' ? m(paise(values[item.key]), locale) : values[item.key] || '—'}</dd></div>)}</dl>
        <ErrorText>{message}</ErrorText>
        <button className="btn primary" disabled={busy} onClick={async () => {
          if (!profile.name || !validHours(profile.standardHours) || profile.standardHours === 0 || !validPaise(profile.dailyWage) || !validPaise(profile.overtimeRate)) { setError(t('failed')); return }
          setBusy(true)
          try { await save(profile, values.employer.trim()) } catch (failure) { setError(errText(failure, t)) } finally { setBusy(false) }
        }}><Check size={18} aria-hidden="true" />{t('confirm')}</button>
      </>)}
    </div>
  </main>
}

function Auth({ t }: { t: Translate }) {
  const [type, setType] = useState<'email' | 'phone'>('email')
  const [value, setValue] = useState('')
  const [sent, setSent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setBusy(true); setError('')
    const target = value.trim()
    const token = String(new FormData(event.currentTarget).get('otp') ?? '').trim()
    try {
      const client = await cloud()
      const result = sent ? await client.auth.verifyOtp(type === 'email' ? { email: target, token, type: 'email' } : { phone: target, token, type: 'sms' })
        : await client.auth.signInWithOtp(type === 'email' ? { email: target, options: { emailRedirectTo: window.location.origin } } : { phone: target })
      if (result.error) throw result.error
      setSent(true)
    } catch (failure) { setError(errText(failure, t)) } finally { setBusy(false) }
  }
  return <form className="auth-form" onSubmit={submit}>
    <div className="periods" role="group" aria-label={t('signIn')}>{(['email', 'phone'] as const).map((item) => <button type="button" key={item} aria-pressed={item === type} onClick={() => { setType(item); setValue(''); setSent(false); setError('') }}>{t(item)}</button>)}</div>
    <Field label={t(type)} type={type === 'email' ? 'email' : 'tel'} autoComplete={type === 'email' ? 'email' : 'tel'} placeholder={type === 'phone' ? '+91' : undefined} value={value} onChange={(e) => { setValue(e.target.value); setSent(false) }} required />
    {sent && <><p role="status">{t('codeSent')}</p><Field label={t('code')} name="otp" inputMode="numeric" autoComplete="one-time-code" required /></>}
    <ErrorText>{error}</ErrorText><button className="btn secondary" disabled={busy}>{t(sent ? 'verifyCode' : 'sendCode')}</button>
  </form>
}

export function ProfilePage({ store, signedIn, demo, launch, change, logout, remove, clear, scope, edge, ...page }: Page & {
  store: Store; signedIn: boolean; demo: boolean; launch: () => Promise<void>; change: (locale: Locale) => void
  logout: () => Promise<void>; remove: () => Promise<void>; clear: () => Promise<void>; scope: string; edge?: VoiceEdge
}) {
  const { t, ledger, locale, mutate, notify, go } = page
  const profile = ledger.profile!
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [newEmployer, setNewEmployer] = useState(false)
  const update = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setBusy(true); setError('')
    const form = new FormData(event.currentTarget)
    const value = (key: string) => String(form.get(key) ?? '').trim()
    const settings = { name: value('name'), occupation: value('occupation'), dailyWage: paise(value('dailyWage')), overtimeRate: paise(value('overtimeRate')),
      standardHours: Number(value('standardHours')), employerId: value('employer') || null, playback: form.has('playback'), notifications: form.has('notifications') }
    try {
      if (!settings.name || !validPaise(settings.dailyWage) || !validPaise(settings.overtimeRate) || !validHours(settings.standardHours) || !settings.standardHours) throw new Error('failed')
      if (settings.notifications && 'Notification' in window && Notification.permission === 'default') await Notification.requestPermission()
      await mutate((current) => ({ ...current, profile: { ...current.profile!, ...settings } })); notify(t('saved'))
    } catch (failure) { setError(errText(failure, t)) } finally { setBusy(false) }
  }
  const saveEmployer = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const name = String(new FormData(event.currentTarget).get('newEmployer') ?? '').trim()
    try { await mutate((current) => addEmployer(current, name)); setNewEmployer(false); notify(t('saved')) } catch (failure) { setError(errText(failure, t)) }
  }
  const sync: Key = store.syncState === 'failed' ? 'syncFailed' : store.syncState
  return <>
    <Heading title={t('profile')} />
    <Section title={t('settings')} action={<Language label={t('language')} locale={locale} change={change} />}>
      <form className="entry-form" onSubmit={update}>
        <Field label={t('name')} name="name" defaultValue={profile.name} required maxLength={120} />
        <Field label={t('occupation')} name="occupation" defaultValue={profile.occupation} maxLength={120} />
        <Field label={t('dailyWage')} name="dailyWage" defaultValue={profile.dailyWage / 100} type="number" min="0" max="99999999.99" step=".01" required />
        <Field label={t('hours')} name="standardHours" defaultValue={profile.standardHours} type="number" min=".01" max="24" step=".01" required />
        <Field label={t('rate')} name="overtimeRate" defaultValue={profile.overtimeRate / 100} type="number" min="0" max="99999999.99" step=".01" />
        <EmployerSelect t={t} list={ledger.employers} initial={profile.employerId ?? ''} />
        <label className="check-field"><input type="checkbox" name="playback" defaultChecked={profile.playback} />{t('playback')}</label>
        <label className="check-field"><input type="checkbox" name="notifications" defaultChecked={profile.notifications} />{t('notifications')}</label>
        <p className="muted field-wide">{t('notificationNote')}</p>
        <div className="field-wide"><ErrorText>{error}</ErrorText><button className="btn primary" disabled={busy}>{t('save')}</button></div>
      </form>
    </Section>
    <Section title={voiceSettingsTitle(locale)}><VoiceSettings key={locale} {...{ locale, scope, edge }} /></Section>
    <Section title={t('employers')} action={<button className="btn secondary" aria-expanded={newEmployer} onClick={() => setNewEmployer(!newEmployer)}><Plus size={17} aria-hidden="true" />{t('addEmployer')}</button>}>
      {!!ledger.employers.length && <ul className="employer-list">{ledger.employers.map((item) => <li key={item.id}>{item.name}</li>)}</ul>}
      {newEmployer && <form className="actions align-end" onSubmit={saveEmployer}><Field label={t('employer')} name="newEmployer" maxLength={120} required /><button className="btn primary">{t('save')}</button></form>}
    </Section>
    <Section title={t('data')}>
      <p role="status">{t(sync)}{store.queued ? ` · ${store.queued}` : ''}</p>
      <div className="actions">
        <button className="btn secondary" onClick={() => exportLedger(ledger)}><Download size={18} aria-hidden="true" />{t('download')}</button>
        {store.syncState === 'failed' && <button className="btn secondary" onClick={store.retry}>{t('retry')}</button>}
        {store.syncState === 'conflict' && <ConfirmDialog t={t} title={t('replace')} description={t('replaceDesc')} label={t('replace')} trigger={<button className="btn secondary">{t('replace')}</button>} action={store.acceptCloud} />}
        <ConfirmDialog t={t} title={t('clear')} description={t('destructive')} trigger={<button className="btn secondary">{t('clear')}</button>} action={clear} />
        {signedIn && <ConfirmDialog t={t} title={t('deleteAccount')} description={t('destructive')} trigger={<button className="btn plain">{t('deleteAccount')}</button>} action={remove} />}
      </div>
      <details className="help"><summary>{t('privacy')}</summary><p>{t('privacyText')}</p></details>
    </Section>
    <Section title={t('signIn')}>
      {signedIn ? <button className="btn secondary" onClick={() => void logout().catch(() => notify(t('failed')))}>{t('logout')}</button>
        : !demo && cloudConfigured ? <Auth t={t} /> : <p className="muted">{t(demo ? 'demoHint' : 'cloudUnavailable')}</p>}
      {!demo && <button className="btn secondary" onClick={() => void launch().catch(() => notify(t('failed')))}>{t('demo')}</button>}
      <button className="btn plain" onClick={() => go('help')}>{t('help')}</button>
    </Section>
  </>
}

export function addEmployer(ledger: Ledger, name: string) {
  const clean = name.trim()
  if (!clean || clean.length > 120) throw new Error('invalidEmployer')
  return ledger.employers.some((item) => item.name.toLocaleLowerCase() === clean.toLocaleLowerCase()) ? ledger : {
    ...ledger, employers: [...ledger.employers, { id: id(), name: clean }],
  }
}
