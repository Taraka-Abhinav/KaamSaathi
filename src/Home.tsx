import { useState } from 'react'
import { ArrowDownLeft, ArrowRight, ArrowUpRight, Bell, CalendarDays, Clock3, FileText, Plus, Wallet, WalletCards } from 'lucide-react'
import { earnings, inRange, periodRange, receivedByWork, shiftDate, stats, status, today } from './ledger'
import type { Period, Work } from './ledger'
import type { Key } from './strings'
import { dateText, employerName, Empty, LinkButton, m, MicButton, PeriodSelect, Section } from './ui'
import type { Page } from './ui'

export function Badge({ earned, received, t }: { earned: number; received: number; t: Page['t'] }) {
  const value = status(earned, received)
  return <span className={`badge ${value}`}>{t(value)}</span>
}

export function EarningsChart({ t, locale, ledger, monthly = false }: Pick<Page, 't' | 'locale' | 'ledger'> & { monthly?: boolean }) {
  const now = today()
  const count = monthly ? 6 : 7
  const buckets = Array.from({ length: count }, (_, index) => {
    const offset = index - count + 1
    const date = new Date(`${now.slice(0, 7)}-01T12:00:00Z`)
    date.setUTCMonth(date.getUTCMonth() + offset)
    const key = monthly ? date.toISOString().slice(0, 7) : shiftDate(now, offset)
    const label = dateText(monthly ? `${key}-01` : key, locale, monthly ? { month: 'short' } : { weekday: 'short' })
    const amount = ledger.work.reduce((sum, row) => row.date.startsWith(key) ? sum + earnings(row) : sum, 0)
    return { key, label, amount }
  })
  const max = Math.max(100, ...buckets.map((item) => item.amount))
  return <div className="chart"><div className="chart-scale" aria-hidden="true"><span>{m(max, locale)}</span><span>{m(Math.round(max / 2), locale)}</span><span>{m(0, locale)}</span></div>
    <ul className="chart-bars" aria-label={t(monthly ? 'monthly' : 'weekly')}>{buckets.map(({ key, label, amount }) =>
      <li key={key} title={`${label} · ${m(amount, locale)}`}><span className="sr-only">{label} {m(amount, locale)}</span><div className="bar-space" aria-hidden="true"><div className={`chart-bar ${key === now ? 'today-bar' : ''}`} style={{ height: amount ? `${Math.max(2, 100 * amount / max)}%` : '3px' }} /></div><span aria-hidden="true">{label}</span></li>,
    )}</ul>
  </div>
}

const metrics = [
  { key: 'total', field: 'earned', icon: Wallet, theme: 'green' },
  { key: 'received', field: 'received', icon: ArrowDownLeft, theme: 'teal' },
  { key: 'pending', field: 'pending', icon: Clock3, theme: 'amber' },
  { key: 'days', field: 'days', icon: CalendarDays, theme: 'blue' },
] as const

export function Home({ startVoice, ...page }: Page & { startVoice: (text?: string, listen?: boolean) => void }) {
  const { t, locale, ledger, go } = page
  const [period, setPeriod] = useState<Period>('all')
  const due = ledger.reminders.filter((item) => !item.completed).sort((a, b) => a.datetime.localeCompare(b.datetime)).slice(0, 2)
  const received = receivedByWork(ledger.payments)
  const summary = stats(ledger.work.filter((row) => inRange(row.date, periodRange(period))), received)
  const recent = ledger.work.slice().reverse().sort((a, b) => b.date.localeCompare(a.date)).slice(0, 3)
  const prompts: Key[] = ['todayWork', 'askPending', 'askPayment', 'askMonth']
  return <>
    <header className="home-greeting">
      <div><p className="date-kicker"><CalendarDays size={15} aria-hidden="true" />{dateText(today(), locale, { weekday: 'long', month: 'long', day: 'numeric' })}</p>
        <h1>{ledger.profile?.name ? t('greeting', { name: ledger.profile.name.split(/\s+/)[0] }) : t('welcome')}</h1><p>{t('overviewText')}</p></div>
      <button className="btn primary" onClick={() => go('work')}><Plus size={20} aria-hidden="true" />{t('record')}</button>
    </header>
    <section className="voice-hero" aria-labelledby="home-voice">
      <div className="hero-content">
        <div className="hero-sound" aria-hidden="true"><i /><i /><i /><i /><i /></div>
        <h2 id="home-voice">{t('askVoice')}</h2><p>{t('voiceDesc')}</p>
        <div className="hero-examples" aria-label={t('trySaying')}>{prompts.map((prompt) => <button key={prompt} onClick={() => startVoice(t(prompt))}>{t(prompt)}<ArrowUpRight size={14} aria-hidden="true" /></button>)}</div>
      </div>
      <div className="hero-mic"><MicButton name={t('tapSpeak')} action={() => startVoice(undefined, true)} /><span aria-hidden="true">{t('tapSpeak')}</span></div>
    </section>
    <section className="metrics-section" aria-labelledby="overview-title">
      <div className="section-head"><h2 id="overview-title">{t('overview')}</h2><PeriodSelect t={t} value={period} change={(value) => setPeriod(value as Period)} /></div>
      <div className="metrics">{metrics.map(({ key, field, icon: Icon, theme }) =>
        <article className={`card metric ${theme}`} key={key}><span className="metric-icon"><Icon size={22} aria-hidden="true" /></span><div><p>{t(key)}</p><strong>{field === 'days' ? new Intl.NumberFormat(locale).format(summary.days) : m(summary[field], locale)}</strong></div></article>,
      )}</div>
    </section>
    <div className="dashboard-grid">
      <Section title={t('weekly')} action={<LinkButton action={() => go('reports')}>{t('reports')}</LinkButton>}><EarningsChart {...page} /></Section>
      <Section title={t('recent')} action={<LinkButton action={() => go('history')}>{t('viewAll')}</LinkButton>}>
        {recent.length ? <ul className="activity">{recent.map((row) => <ActivityRow key={row.id} row={row} amount={received.get(row.id) ?? 0} page={page} />)}</ul> : <Empty>{t('noWork')}</Empty>}
      </Section>
      <Section title={t('reminders')} action={<LinkButton action={() => go('reminders')}>{t('viewAll')}</LinkButton>}>
        {due.length ? <ul className="activity">{due.map((item) => <li key={item.id}><span className="row-icon"><Bell size={18} aria-hidden="true" /></span><div><strong>{item.title}</strong><small>{dateText(item.datetime, locale)}</small></div><span>{item.amount !== null ? m(item.amount, locale) : ''}</span></li>)}</ul> : <Empty>{t('noReminders')}</Empty>}
      </Section>
      <div className="quick-actions">
        <button className="card quick-action" onClick={() => go('payments')}><WalletCards aria-hidden="true" /><span>{t('recordPayment')}</span><ArrowRight size={18} aria-hidden="true" /></button>
        <button className="card quick-action" onClick={() => go('reports')}><FileText aria-hidden="true" /><span>{t('reports')}</span><ArrowRight size={18} aria-hidden="true" /></button>
      </div>
    </div>
  </>
}

function ActivityRow({ row, amount, page: { t, ledger, locale } }: { row: Work; amount: number; page: Page }) {
  return <li><div className="row-icon"><CalendarDays size={18} aria-hidden="true" /></div><div><strong>{employerName(ledger.employers, row.employerId, t)}</strong><small>{dateText(row.date, locale)}</small></div><div className="row-money"><strong>{m(earnings(row), locale)}</strong><Badge earned={earnings(row)} received={amount} t={t} /></div></li>
}
