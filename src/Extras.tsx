import { useState } from 'react'
import type { FormEvent } from 'react'
import { Bell, Check, Download, Plus, Share2, Volume2 } from 'lucide-react'
import { EarningsChart } from './Home'
import { download, reportCSV, reportPDF } from './exports'
import { id, inRange, paise, periodRange, receivedByWork, stats, today, validDate, validPaise } from './ledger'
import type { Period, Reminder } from './ledger'
import { Empty, EmployerSelect, ErrorText, Field, Heading, PeriodSelect, Section, TextArea, dateText, employerName, errText, m } from './ui'
import type { Page } from './ui'
import { speak } from './voice'
import type { VoiceEdge } from './voice'
import { preferredVoice, speechConsent } from './voice/voicePreference'
import { voiceCopy } from './i18n/voice'

export function Reports({ initial = 'month', ...page }: Page & { initial?: Period }) {
  const { t, locale, ledger } = page
  const [period, setPeriod] = useState<Period | 'custom'>(initial)
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const range: [string, string] = period === 'custom' ? [from, to || '9999-12-31'] : periodRange(period)
  const rows = ledger.work.filter((row) => inRange(row.date, range)).sort((a, b) => b.date.localeCompare(a.date))
  const payments = ledger.payments.filter((payment) => inRange(payment.date, range)).sort((a, b) => b.date.localeCompare(a.date))
  const received = receivedByWork(ledger.payments)
  const summary = stats(rows, received)
  const groups = [...new Set(rows.map((row) => row.employerId))]
  const report = { ...page, rows, payments, period: period === 'custom' ? `${from || '…'} – ${to || '…'}` : t(period) }
  const [file, setFile] = useState<File>()
  const share = async () => {
    if (!navigator.canShare?.({ files: [new File([], 'report.pdf', { type: 'application/pdf' })] })) { setError(t('noShare')); return }
    setBusy(true); setError('')
    try {
      const pdf = file ?? new File([await reportPDF(report)], 'KaamSaathi-report.pdf', { type: 'application/pdf' })
      setFile(pdf)
      await navigator.share({ files: [pdf], title: 'KaamSaathi' })
    } catch (cause) {
      if (cause instanceof DOMException && (cause.name === 'AbortError' || (!file && cause.name === 'NotAllowedError'))) return
      setError(t('noShare'))
    } finally { setBusy(false) }
  }
  return <>
    <Heading title={t('reports')} />
    <section className="card section">
      <PeriodSelect t={t} custom value={period} change={(value) => { setFile(undefined); setPeriod(value) }} />
      {period === 'custom' && <div className="filters"><Field label={t('dateFrom')} type="date" value={from} onChange={(e) => { setFile(undefined); setFrom(e.target.value) }} /><Field label={t('dateTo')} type="date" value={to} onChange={(e) => { setFile(undefined); setTo(e.target.value) }} /></div>}
      <dl className="report-summary">
        <div><dt>{t('total')}</dt><dd>{m(summary.earned, locale)}</dd></div><div><dt>{t('received')}</dt><dd>{m(summary.received, locale)}</dd></div>
        <div><dt>{t('pending')}</dt><dd>{m(summary.pending, locale)}</dd></div><div><dt>{t('days')}</dt><dd>{summary.days}</dd></div>
        <div><dt>{t('hours')}</dt><dd>{summary.hours}</dd></div><div><dt>{t('overtime')}</dt><dd>{m(summary.overtime, locale)}</dd></div>
        <div><dt>{t('average')}</dt><dd>{m(summary.average, locale)}</dd></div>
      </dl>
      <p className="muted">{t('workerReport')}</p><ErrorText>{error}</ErrorText>
      <div className="actions">
        <button className="btn primary" disabled={busy} onClick={async () => {
          setBusy(true); setError('')
          try { download(await reportPDF(report), 'KaamSaathi-report.pdf') } catch { setError(t('failed')) } finally { setBusy(false) }
        }}><Download size={18} aria-hidden="true" />{t('pdf')}</button>
        <button className="btn secondary" onClick={() => download(reportCSV(report), 'KaamSaathi-report.csv')}>{t('csv')}</button>
        <button className="btn secondary" disabled={busy} onClick={() => void share()}><Share2 size={17} aria-hidden="true" />{file ? `${t('share')} · PDF` : t('share')}</button>
      </div>
    </section>
    <div className="dashboard-grid"><Section title={t('weekly')}><EarningsChart {...page} /></Section><Section title={t('monthly')}><EarningsChart {...page} monthly /></Section></div>
    <Section title={t('breakdown')}>
      {groups.length ? <ul className="activity compact">{groups.map((key) => {
        const total = stats(rows.filter((row) => row.employerId === key), received)
        return <li key={key ?? ''}><div><strong>{employerName(ledger.employers, key, t)}</strong><small>{t('pending')} · {m(total.pending, locale)}</small></div><strong>{m(total.earned, locale)}</strong></li>
      })}</ul> : <Empty>{t('noWork')}</Empty>}
    </Section>
    <Section title={t('paymentHistory')}>{payments.length ? <ul className="activity compact">{payments.map((payment) => <li key={payment.id}><div><strong>{employerName(ledger.employers, payment.employerId, t)}</strong><small>{dateText(payment.date, locale)}</small></div><strong>{m(payment.amount, locale)}</strong></li>)}</ul> : <Empty>{t('noPayments')}</Empty>}</Section>
  </>
}

export function Reminders({ t, locale, ledger, mutate, notify }: Page) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const value = (name: string) => String(form.get(name) ?? '').trim()
    const amount = value('amount') ? paise(value('amount')) : null
    if (!value('title') || !validDate(value('date')) || (amount !== null && !validPaise(amount))) { setError(t('failed')); return }
    const record: Reminder = { id: id(), employerId: value('employer') || null, title: value('title'), description: value('notes'),
      amount, datetime: `${value('date')}T${value('time') || '09:00'}:00+05:30`, completed: false }
    setBusy(true)
    try { await mutate((current) => ({ ...current, reminders: [...current.reminders, record] })); notify(t('saved')); setOpen(false) }
    catch (failure) { setError(errText(failure, t)) } finally { setBusy(false) }
  }
  return <>
    <Heading title={t('reminders')}><button className="btn primary" aria-expanded={open} onClick={() => { setOpen(!open); setError('') }}><Plus size={18} aria-hidden="true" />{t('addReminder')}</button></Heading>
    <p className="notice">{t('notificationNote')}</p>
    {open && <section className="card form-card"><form className="entry-form" onSubmit={save}>
      <Field name="title" label={t('reminderTitle')} maxLength={150} required />
      <Field name="date" label={t('date')} type="date" defaultValue={today()} required />
      <Field name="time" label={t('time')} type="time" defaultValue="09:00" />
      <EmployerSelect list={ledger.employers} t={t} initial={ledger.profile?.employerId ?? ''} />
      <Field name="amount" label={`${t('amount')} · ${t('optional')}`} type="number" min="0" max="99999999.99" step=".01" inputMode="decimal" />
      <TextArea name="notes" label={t('notes')} /><div className="field-wide"><ErrorText>{error}</ErrorText><button className="btn primary" disabled={busy}>{t('save')}</button></div>
    </form></section>}
    {[false, true].map((completed) => {
      const reminders = ledger.reminders.filter((row) => row.completed === completed).sort((a, b) => a.datetime.localeCompare(b.datetime))
      return <Section key={String(completed)} title={t(completed ? 'completed' : 'upcoming')}>{reminders.length ? <ul className="activity">{reminders.map((row) => <li key={row.id}>
        <span className="row-icon"><Bell size={18} aria-hidden="true" /></span>
        <div><strong>{row.title}</strong><small>{dateText(row.datetime, locale, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })} · {employerName(ledger.employers, row.employerId, t)}{row.amount !== null ? ` · ${m(row.amount, locale)}` : ''}</small>
          {row.description && <small>{row.description}</small>}{!row.completed && Date.parse(row.datetime) <= Date.now() && <span className="badge unpaid">{t('due')}</span>}</div>
        {!row.completed && <button className="btn secondary" onClick={() => void mutate((current) => ({ ...current, reminders: current.reminders.map((item) => item.id === row.id ? { ...item, completed: true } : item) })).then(() => notify(t('saved')), () => notify(t('failed')))}><Check size={15} aria-hidden="true" />{t('done')}</button>}
      </li>)}</ul> : <Empty>{t('noReminders')}</Empty>}</Section>
    })}
  </>
}

export function Help({ t, locale, scope, edge }: Page & { scope: string; edge?: VoiceEdge }) {
  const [error, setError] = useState('')
  const topics = [ ['record', 'helpWork'], ['recordPayment', 'helpPay'], ['pending', 'helpPending'], ['edit', 'helpEdit'], ['offline', 'helpOffline'], ['dictation', 'helpDictation'] ] as const
  return <>
    <Heading title={t('help')}><button className="btn primary" onClick={() => {
      setError('')
      speak(topics.map(([title, body]) => `${t(title)}. ${t(body)}`).join(' '), locale, {
        edge, voice: preferredVoice(scope, locale), consent: speechConsent(scope),
        onError: () => setError(voiceCopy(locale).playbackUnavailable),
      })
    }}><Volume2 size={18} aria-hidden="true" />{t('tutorial')}</button></Heading>
    <ErrorText>{error}</ErrorText>
    <section className="card section help">{topics.map(([title, body]) => <details key={title}><summary>{t(title)}</summary><p>{t(body)}</p></details>)}</section>
  </>
}
