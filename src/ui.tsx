import { useEffect, useState } from 'react'
import type { InputHTMLAttributes, ReactNode } from 'react'
import * as Dialog from '@radix-ui/react-dialog'
import { ArrowRight, Mic, X } from 'lucide-react'
import { locales } from './i18n'
import type { Locale } from './i18n'
import type { Employer, Ledger, Period } from './ledger'
import { money, today } from './ledger'
import type { Key, Translate } from './strings'

export type View = 'home' | 'history' | 'voice' | 'payments' | 'profile' | 'reports' | 'reminders' | 'help' | 'work'
export const views: View[] = ['home', 'history', 'voice', 'payments', 'profile', 'reports', 'reminders', 'help', 'work']
export const periods: Period[] = ['today', 'week', 'month', 'all']
export type Page = {
  t: Translate; locale: Locale; ledger: Ledger; go: (view: View) => void
  mutate: (apply: (value: Ledger) => Ledger) => Promise<void>; notify: (message: string) => void
}
export const m = (value: number, locale: Locale) => money(value, locale)
export const dateText = (value: string, locale: Locale, options: Intl.DateTimeFormatOptions = { weekday: 'short', day: 'numeric', month: 'short' }) => new Intl.DateTimeFormat(locale, { ...options, timeZone: 'Asia/Kolkata' }).format(new Date(value.length === 10 ? value + 'T12:00:00+05:30' : value))
export const employerName = (employers: Employer[], id: string | null, t: Translate) => employers.find((e) => e.id === id)?.name ?? t('noEmployer')
export const errText = (error: unknown, t: Translate) => {
  const keys: Key[] = ['invalidWork', 'invalidPayment', 'invalidEmployer', 'allocatedWork', 'noRecord', 'cloudUnavailable']
  const message = error instanceof Error ? error.message as Key : null
  return t(message && keys.includes(message) ? message : 'failed')
}

export function Brand() {
  return <div className="brand"><img src="/icon.svg" width="38" height="38" alt="" /><span>Kaam<span>Saathi</span></span></div>
}
export function Heading({ title, children }: { title: string; children?: ReactNode }) {
  return <header className="page-head"><h1>{title}</h1>{children}</header>
}
export function Section({ title, action, children, className = '' }: { title: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return <section className={`card section ${className}`}><div className="section-head"><h2>{title}</h2>{action}</div>{children}</section>
}
export function Empty({ children }: { children: ReactNode }) {
  return <p className="empty">{children}</p>
}
export function Field({ label, ...props }: InputHTMLAttributes<HTMLInputElement> & { label: string }) {
  return <label className="field"><span>{label}</span><input {...props} /></label>
}
export function TextArea({ label, name, value }: { label: string; name: string; value?: string }) {
  return <label className="field field-wide"><span>{label}</span><textarea name={name} defaultValue={value} maxLength={500} rows={3} /></label>
}
export function ErrorText({ children }: { children: ReactNode }) {
  return children ? <p className="error" role="alert">{children}</p> : null
}
export function Language({ label, locale, change }: { label: string; locale: Locale; change: (locale: Locale) => void }) {
  return <label className="language"><span className="sr-only">{label}</span><select value={locale} onChange={(e) => change(e.target.value as Locale)}>{locales.map((item) => <option key={item.id} value={item.id} lang={item.id}>{item.name}</option>)}</select></label>
}
export function PeriodSelect({ t, value, change, custom }: { t: Translate; value: Period | 'custom'; change: (period: Period | 'custom') => void; custom?: boolean }) {
  const choices = custom ? [...periods, 'custom' as const] : periods
  return <div className="periods" role="group" aria-label={t('date')}>{choices.map((item) => <button type="button" key={item} aria-pressed={value === item} onClick={() => change(item)}>{t(item)}</button>)}</div>
}
export function EmployerSelect({ t, list, initial, all, onChange }: { t: Translate; list: Employer[]; initial?: string; all?: boolean; onChange?: (id: string) => void }) {
  return <label className="field"><span>{t('employer')}</span><select name="employer" defaultValue={initial ?? (all ? '*' : '')} onChange={(e) => onChange?.(e.currentTarget.value)}>
    {all && <option value="*">{t('allEmployers')}</option>}<option value="">{t('noEmployer')}</option>
    {list.map((e) => <option value={e.id} key={e.id}>{e.name}</option>)}
  </select></label>
}
export function DateField({ t, initial = today() }: { t: Translate; initial?: string }) {
  return <Field label={t('date')} type="date" name="date" defaultValue={initial} max={today()} required />
}
export function MicButton({ name, action, className = '' }: { name: string; action: () => void; className?: string }) {
  return <button type="button" className={`mic-orb ${className}`} onClick={action} aria-label={name}><Mic size={38} aria-hidden="true" /></button>
}
export function LinkButton({ children, action }: { children: ReactNode; action: () => void }) {
  return <button type="button" className="link-btn" onClick={action}>{children}<ArrowRight size={17} aria-hidden="true" /></button>
}
export function ConfirmDialog({ t, title, description, action, trigger, label, danger = true }: { t: Translate; title: string; description: string; action: () => Promise<void>; trigger: ReactNode; label?: string; danger?: boolean }) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  return <Dialog.Root open={open} onOpenChange={(value) => { if (!busy) { setOpen(value); setError('') } }}>
    <Dialog.Trigger asChild>{trigger}</Dialog.Trigger>
    <Dialog.Portal><Dialog.Overlay className="dialog-shade" /><Dialog.Content className="dialog">
      <Dialog.Title>{title}</Dialog.Title><Dialog.Description>{description}</Dialog.Description>
      <Dialog.Close className="icon-btn dialog-close" aria-label={t('close')}><X size={21} aria-hidden="true" /></Dialog.Close>
      <ErrorText>{error}</ErrorText><div className="actions">
        <Dialog.Close className="btn secondary" disabled={busy}>{t('cancel')}</Dialog.Close>
        <button className={`btn ${danger ? 'danger' : 'primary'}`} disabled={busy} onClick={async () => {
          setBusy(true)
          try { await action(); setOpen(false) } catch (failure) { setError(errText(failure, t)) } finally { setBusy(false) }
        }}>{label ?? t('remove')}</button>
      </div>
    </Dialog.Content></Dialog.Portal>
  </Dialog.Root>
}

export function useOnline() {
  const [online, setOnline] = useState(navigator.onLine)
  useEffect(() => {
    const change = () => setOnline(navigator.onLine)
    window.addEventListener('online', change)
    window.addEventListener('offline', change)
    return () => { window.removeEventListener('online', change); window.removeEventListener('offline', change) }
  }, [])
  return online
}
