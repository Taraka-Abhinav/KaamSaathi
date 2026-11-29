import { useState } from 'react'
import type { FormEvent } from 'react'
import { ArrowLeft, ArrowRight, Check, Clock3, Plus, Wallet } from 'lucide-react'
import { advances, allocatePayment, deleteWork, earnings, extra, id, inRange, paise, periodRange, receivedByWork, sameWork, saveWork, status, today } from './ledger'
import type { Ledger, Payment, Period, Work } from './ledger'
import { Badge } from './Home'
import { ConfirmDialog, DateField, Empty, EmployerSelect, ErrorText, Field, Heading, LinkButton, PeriodSelect, Section, TextArea, dateText, employerName, errText, m } from './ui'
import type { Page } from './ui'

const readText = (form: FormData, name: string) => String(form.get(name) ?? '').trim()
const readNumber = (form: FormData, name: string) => Number(readText(form, name))
const rupees = { type: 'number', min: '0', max: '99999999.99', step: '.01', inputMode: 'decimal' } as const
const hours = { type: 'number', min: '0', max: '24', step: '.01', inputMode: 'decimal' } as const

export function WorkPage({ row, close, ...page }: Page & { row?: Work; close: () => void }) {
  const { t, locale, ledger, mutate, notify } = page
  const [recordId] = useState(() => row?.id ?? id())
  const [draft, setDraft] = useState<{ row: Work; initial: number }>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [preview, setPreview] = useState({ base: row?.baseWage ?? ledger.profile?.dailyWage ?? 0, hours: row?.overtimeHours ?? 0, rate: row?.overtimeRate ?? ledger.profile?.overtimeRate ?? 0, initial: 0 })
  const allocated = row ? receivedByWork(ledger.payments).get(row.id) ?? 0 : 0
  const totals = (form: FormData) => ({ base: paise(readNumber(form, 'base')), hours: readNumber(form, 'overtime'), rate: paise(readNumber(form, 'rate')), initial: paise(readNumber(form, 'initial')) })
  const review = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const values = totals(form)
    const entry: Work = { id: recordId, date: readText(form, 'date'), employerId: readText(form, 'employer') || null, project: readText(form, 'project'), hours: readNumber(form, 'hours'), baseWage: values.base, overtimeHours: values.hours, overtimeRate: values.rate, notes: readText(form, 'notes') }
    try { saveWork(ledger, entry, values.initial); setDraft({ row: entry, initial: values.initial }); setError('') } catch (failure) { setError(errText(failure, t)) }
  }
  const total = preview.base + Math.round(Math.round(preview.hours * 100) * preview.rate / 100)
  const duplicate = draft && !row && ledger.work.some((record) => record.date === draft.row.date && record.employerId === draft.row.employerId && record.hours === draft.row.hours && record.baseWage === draft.row.baseWage)
  return <>
    <button className="link-btn back-link" onClick={close}><ArrowLeft size={17} aria-hidden="true" />{t('back')}</button>
    <Heading title={row ? `${t('edit')} · ${t('record')}` : t('record')} />
    <section className="card form-card">
      <form hidden={!!draft} className="entry-form" onChange={(event) => setPreview(totals(new FormData(event.currentTarget)))} onSubmit={review}>
        <DateField t={t} initial={row?.date} /><EmployerSelect t={t} list={ledger.employers} initial={row?.employerId ?? (row ? '' : ledger.profile?.employerId ?? '')} />
        <Field name="project" label={`${t('project')} · ${t('optional')}`} defaultValue={row?.project} maxLength={150} />
        <Field {...hours} min=".01" name="hours" label={t('hours')} defaultValue={row?.hours ?? ledger.profile?.standardHours ?? 8} required />
        <Field {...rupees} name="base" label={t('wage')} defaultValue={(row?.baseWage ?? ledger.profile?.dailyWage ?? 0) / 100} required />
        {!row && <Field {...rupees} name="initial" label={t('amountReceived')} defaultValue={0} />}
        <Field {...hours} name="overtime" label={t('overtimeHours')} defaultValue={row?.overtimeHours ?? 0} />
        <Field {...rupees} name="rate" label={t('rate')} defaultValue={(row?.overtimeRate ?? ledger.profile?.overtimeRate ?? 0) / 100} />
        <TextArea name="notes" label={`${t('notes')} · ${t('optional')}`} value={row?.notes} />
        <div className="field-wide"><FinancialSummary {...{ t, locale, total, received: allocated + preview.initial, overtime: total - preview.base }} /></div>
        <div className="field-wide"><ErrorText>{error}</ErrorText><button className="btn primary" type="submit">{t('review')}<ArrowRight size={18} aria-hidden="true" /></button></div>
      </form>
      {draft && <div className="review" role="region" aria-label={t('review')}>
        <h2 tabIndex={-1} ref={(node) => { node?.focus() }}>{t('review')}</h2>
        <p>{dateText(draft.row.date, locale)} · {employerName(ledger.employers, draft.row.employerId, t)} · {draft.row.hours} {t('hoursUnit')}</p>
        <FinancialSummary {...{ t, locale, total: earnings(draft.row), received: allocated + draft.initial, overtime: extra(draft.row) }} />
        {duplicate && <p className="notice">{t('duplicates')}</p>}
        <ErrorText>{error}</ErrorText><div className="actions"><button className="btn secondary" disabled={busy} onClick={() => { setDraft(undefined); setError('') }}>{t('back')}</button>
          <button className="btn primary" disabled={busy} onClick={async () => {
            setBusy(true)
            try {
              await mutate((current) => {
                if (row && !sameWork(current.work.find((entry) => entry.id === row.id), row)) throw new Error('noRecord')
                return saveWork(current, draft.row, draft.initial)
              })
              notify(t('workSaved')); close()
            } catch (failure) { setError(errText(failure, t)) } finally { setBusy(false) }
          }}><Check size={18} aria-hidden="true" />{t('confirm')}</button></div>
      </div>}
    </section>
  </>
}

function FinancialSummary({ t, locale, total, received, overtime }: Pick<Page, 't' | 'locale'> & { total: number; received: number; overtime?: number }) {
  return <dl className="financial-summary">
    {overtime ? <div><dt>{t('overtime')}</dt><dd>{m(overtime, locale)}</dd></div> : null}
    <div><dt>{t('total')}</dt><dd>{m(total, locale)}</dd></div><div><dt>{t('received')}</dt><dd>{m(received, locale)}</dd></div><div><dt>{t('pending')}</dt><dd>{m(total - received, locale)}</dd></div>
  </dl>
}

export function HistoryPage({ edit, ...page }: Page & { edit: (row: Work) => void }) {
  const { t, locale, ledger, go, mutate, notify } = page
  const [period, setPeriod] = useState<Period | 'custom'>('all')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [query, setQuery] = useState('')
  const [employer, setEmployer] = useState('*')
  const [paid, setPaid] = useState('*')
  const [limit, setLimit] = useState(20)
  const received = receivedByWork(ledger.payments)
  const range: [string, string] = period === 'custom' ? [from, to || '9999-12-31'] : periodRange(period)
  const rows = ledger.work.filter((row) => inRange(row.date, range) &&
    (employer === '*' || (row.employerId ?? '') === employer) &&
    (paid === '*' || status(earnings(row), received.get(row.id) ?? 0) === paid) &&
    `${employerName(ledger.employers, row.employerId, t)} ${row.project} ${row.notes} ${row.date}`.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()),
  ).sort((a, b) => b.date.localeCompare(a.date))
  const byDate = new Map<string, Work[]>()
  for (const row of rows.slice(0, limit)) {
    const group = byDate.get(row.date)
    if (group) group.push(row)
    else byDate.set(row.date, [row])
  }
  return <>
    <Heading title={t('history')}><button className="btn primary" onClick={() => go('work')}><Plus size={19} aria-hidden="true" />{t('record')}</button></Heading>
    <section className="card section">
      <PeriodSelect t={t} value={period} change={setPeriod} custom />
      <div className="filters">
        {period === 'custom' && <><Field label={t('dateFrom')} type="date" value={from} onChange={(e) => setFrom(e.target.value)} /><Field label={t('dateTo')} type="date" value={to} onChange={(e) => setTo(e.target.value)} /></>}
        <Field label={t('search')} type="search" value={query} onChange={(e) => setQuery(e.target.value)} />
        <EmployerSelect t={t} list={ledger.employers} all onChange={setEmployer} />
        <label className="field"><span>{t('status')}</span><select value={paid} onChange={(e) => setPaid(e.target.value)}><option value="*">{t('allStatuses')}</option>{(['paid', 'partial', 'unpaid'] as const).map((item) => <option value={item} key={item}>{t(item)}</option>)}</select></label>
      </div>
    </section>
    {rows.length ? [...byDate].map(([date, records]) => <section className="day-group" key={date}>
      <h2>{dateText(date, locale, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</h2>
      <ul className="record-list">{records.map((row) => {
      const paidAmount = received.get(row.id) ?? 0
      return <li className="card record-row" key={row.id}>
        <div className="record-summary"><div><strong>{employerName(ledger.employers, row.employerId, t)}</strong><small>{dateText(row.date, locale, { day: 'numeric', month: 'short', year: 'numeric' })} · {row.hours} {t('hoursUnit')}{row.project ? ` · ${row.project}` : ''}</small></div><Badge earned={earnings(row)} received={paidAmount} t={t} /></div>
        <FinancialSummary t={t} locale={locale} total={earnings(row)} received={paidAmount} overtime={extra(row)} />
        {row.notes && <p className="muted">{row.notes}</p>}
        <div className="actions"><button className="btn secondary" onClick={() => edit(row)}>{t('edit')}</button>
          <ConfirmDialog t={t} title={t('deleteWork')} description={t('deleteWorkDesc')} trigger={<button className="btn plain">{t('remove')}</button>} action={async () => {
            await mutate((current) => {
              if (!sameWork(current.work.find((entry) => entry.id === row.id), row)) throw new Error('noRecord')
              return deleteWork(current, row.id)
            }); notify(t('removed'))
          }} />
        </div>
      </li>
    })}</ul></section>) : <Empty>{t('noWork')}</Empty>}
    {limit < rows.length && <button className="btn secondary" onClick={() => setLimit((old) => old + 20)}>{t('more')}</button>}
  </>
}

export function PaymentPage(page: Page) {
  const { t, locale, ledger, go, mutate, notify } = page
  const [open, setOpen] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [target, setTarget] = useState(ledger.profile?.employerId ?? '')
  const [draft, setDraft] = useState<{ payment: Payment; workId?: string }>()
  const received = receivedByWork(ledger.payments)
  const unpaid = ledger.work.filter((row) => earnings(row) > (received.get(row.id) ?? 0)).sort((a, b) => a.date.localeCompare(b.date))
  const groups = new Map<string | null, number>()
  for (const row of unpaid) groups.set(row.employerId, (groups.get(row.employerId) ?? 0) + earnings(row) - (received.get(row.id) ?? 0))
  const review = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const workId = readText(form, 'workId') || undefined
    try {
      const payment = allocatePayment(ledger, { id: id(), date: readText(form, 'date'), amount: paise(readNumber(form, 'amount')), employerId: readText(form, 'employer') || null, method: readText(form, 'method'), notes: readText(form, 'notes') }, workId)
      setDraft({ payment, workId }); setError('')
    } catch (failure) { setError(errText(failure, t)) }
  }
  const list = (items: Ledger['payments']) => items.length ? <ul className="activity">{[...items].reverse().sort((a, b) => b.date.localeCompare(a.date)).map((payment) => <li key={payment.id}>
    <span className="row-icon"><Wallet size={17} aria-hidden="true" /></span><div><strong>{employerName(ledger.employers, payment.employerId, t)}</strong><small>{dateText(payment.date, locale)}{payment.method ? ` · ${payment.method === 'cash' || payment.method === 'bank' ? t(payment.method) : payment.method}` : ''}</small></div><div className="row-money"><strong>{m(payment.amount, locale)}</strong>{advances([payment]) > 0 && <small>{t('advances')} · {m(advances([payment]), locale)}</small>}</div>
  </li>)}</ul> : <Empty>{t('noPayments')}</Empty>
  return <>
    <Heading title={t('payments')}><button className="btn primary" aria-expanded={open} onClick={() => { setOpen(!open); setDraft(undefined); setError('') }}><Plus size={19} aria-hidden="true" />{t('recordPayment')}</button></Heading>
    {open && <section className="card form-card">
      <form hidden={!!draft} className="entry-form" onSubmit={review}>
        <DateField t={t} /><EmployerSelect t={t} list={ledger.employers} initial={target} onChange={setTarget} />
        <Field {...rupees} min=".01" name="amount" label={t('amount')} required />
        <label className="field"><span>{t('method')}</span><select name="method"><option value="">{t('optional')}</option><option value="cash">{t('cash')}</option><option value="upi">UPI</option><option value="bank">{t('bank')}</option></select></label>
        <label className="field field-wide"><span>{t('history')}</span><select name="workId" key={target}><option value="">{t('oldest')}</option>{unpaid.filter((row) => (row.employerId ?? '') === target).map((row) => <option key={row.id} value={row.id}>{dateText(row.date, locale)} · {m(earnings(row) - (received.get(row.id) ?? 0), locale)}</option>)}</select></label>
        <TextArea label={t('notes')} name="notes" /><div className="field-wide"><ErrorText>{error}</ErrorText><button className="btn primary" type="submit">{t('review')}<ArrowRight size={18} aria-hidden="true" /></button></div>
      </form>
      {draft && <div className="review" aria-label={t('review')} role="region">
        <h2 tabIndex={-1} ref={(node) => { node?.focus() }}>{t('review')}</h2><p>{dateText(draft.payment.date, locale)} · {employerName(ledger.employers, draft.payment.employerId, t)}</p>
        <dl className="financial-summary"><div><dt>{t('payments')}</dt><dd>{m(draft.payment.amount, locale)}</dd></div><div><dt>{t('allocated')}</dt><dd>{m(draft.payment.amount - advances([draft.payment]), locale)}</dd></div><div><dt>{t('advances')}</dt><dd>{m(advances([draft.payment]), locale)}</dd></div></dl>
        <ErrorText>{error}</ErrorText><div className="actions"><button className="btn secondary" disabled={busy} onClick={() => { setDraft(undefined); setError('') }}>{t('back')}</button><button className="btn primary" disabled={busy} onClick={async () => {
          setBusy(true)
          try {
            await mutate((current) => commitPayment(current, draft.payment, draft.workId))
            notify(t('paymentSaved')); setOpen(false); setDraft(undefined)
          } catch (failure) { setError(errText(failure, t)) } finally { setBusy(false) }
        }}><Check size={18} aria-hidden="true" />{t('confirm')}</button></div>
      </div>}
    </section>}
    <div className="dashboard-grid">
      <Section title={t('pending')} action={<LinkButton action={() => go('reminders')}>{t('reminders')}</LinkButton>}>
        <strong className="balance">{m([...groups.values()].reduce((a, b) => a + b, 0), locale)}</strong>
        {groups.size ? <ul className="activity compact">{[...groups].map(([key, amount]) => <li key={key ?? ''}><div>{employerName(ledger.employers, key, t)}</div><strong>{m(amount, locale)}</strong></li>)}</ul> : <Empty>{t('noPending')}</Empty>}
      </Section>
      <Section title={t('oldest')}>{unpaid.length ? <ul className="activity">{unpaid.slice(0, 5).map((row) => <li key={row.id}><span className="row-icon"><Clock3 size={18} aria-hidden="true" /></span><div><strong>{employerName(ledger.employers, row.employerId, t)}</strong><small>{dateText(row.date, locale)}</small></div><strong>{m(earnings(row) - (received.get(row.id) ?? 0), locale)}</strong></li>)}</ul> : <Empty>{t('noPending')}</Empty>}</Section>
    </div>
    <Section title={t('paymentHistory')}>{list(ledger.payments)}</Section>
  </>
}

export function commitPayment(ledger: Ledger, reviewed: Payment, workId?: string) {
  if (ledger.payments.some((item) => item.id === reviewed.id)) return ledger
  const next = allocatePayment(ledger, reviewed, workId)
  if (JSON.stringify(next.allocations) !== JSON.stringify(reviewed.allocations)) throw new Error('allocatedWork')
  return { ...ledger, payments: [...ledger.payments, next] }
}
