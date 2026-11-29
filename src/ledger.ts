import type { Locale } from './i18n'

export type Period = 'today' | 'week' | 'month' | 'all'
export type Employer = { id: string; name: string }
export type Profile = {
  name: string; language: Locale; occupation: string; dailyWage: number; standardHours: number
  overtimeRate: number; employerId: string | null; playback: boolean; notifications: boolean
}
export type Work = {
  id: string; date: string; employerId: string | null; project: string; hours: number
  baseWage: number; overtimeHours: number; overtimeRate: number; notes: string
}
export type Payment = {
  id: string; date: string; employerId: string | null; amount: number; method: string; notes: string
  allocations: { workId: string; amount: number }[]
}
export type Reminder = {
  id: string; employerId: string | null; title: string; description: string; amount: number | null
  datetime: string; completed: boolean
}
export type Ledger = { profile: Profile | null; employers: Employer[]; work: Work[]; payments: Payment[]; reminders: Reminder[] }
export type Status = 'paid' | 'partial' | 'unpaid'

export const emptyLedger = (): Ledger => ({ profile: null, employers: [], work: [], payments: [], reminders: [] })
export const id = () => crypto.randomUUID()
const maxPaise = 9_999_999_999
const kolkataDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' })
export const today = (date = new Date()) => kolkataDate.format(date)
export const shiftDate = (date: string, days: number) => {
  const shifted = new Date(`${date}T12:00:00Z`)
  shifted.setUTCDate(shifted.getUTCDate() + days)
  return shifted.toISOString().slice(0, 10)
}
export const validDate = (date: string) => /^\d{4}-\d{2}-\d{2}$/.test(date) && !date.startsWith('0000') &&
  !Number.isNaN(Date.parse(`${date}T00:00:00Z`)) && shiftDate(date, 0) === date
export const validPaise = (value: number) => Number.isSafeInteger(value) && value >= 0 && value <= maxPaise
export const validHours = (value: number) => Number.isFinite(value) && value >= 0 && value <= 24 && Math.abs(Math.round(value * 100) - value * 100) < 1e-7
export const money = (value: number, locale = 'en-IN') => new Intl.NumberFormat(locale, { style: 'currency', currency: 'INR', minimumFractionDigits: value % 100 === 0 ? 0 : 2 }).format(value / 100)
export const paise = (value: string | number) => Math.round(Number(value) * 100)
export const extra = (record: Work) => Math.round(Math.round(record.overtimeHours * 100) * record.overtimeRate / 100)
export const earnings = (record: Work) => record.baseWage + extra(record)
export const advances = (payments: Payment[]) => payments.reduce((sum, payment) => sum + payment.amount - payment.allocations.reduce((allocated, row) => allocated + row.amount, 0), 0)
export const receivedByWork = (payments: Payment[]) => {
  const amounts = new Map<string, number>()
  for (const payment of payments) for (const row of payment.allocations) amounts.set(row.workId, (amounts.get(row.workId) ?? 0) + row.amount)
  return amounts
}
export function status(earned: number, received: number): Status {
  if (earned === received) return 'paid'
  return received ? 'partial' : 'unpaid'
}
export function periodRange(period: Period, date = today()): [string, string] {
  if (period === 'today') return [date, date]
  if (period === 'month') return [`${date.slice(0, 7)}-01`, date]
  if (period === 'week') {
    const day = new Date(`${date}T12:00:00Z`).getUTCDay()
    return [shiftDate(date, -((day + 6) % 7)), date]
  }
  return ['', '9999-12-31']
}
export const inRange = (date: string, range: [string, string]) => date >= range[0] && date <= range[1]
export function stats(rows: Work[], received: Map<string, number>) {
  const result = { earned: 0, received: 0, pending: 0, days: 0, hours: 0, overtime: 0, overtimeHours: 0, average: 0 }
  for (const row of rows) {
    result.earned += earnings(row)
    result.received += received.get(row.id) ?? 0
    result.hours += Math.round(row.hours * 100)
    result.overtime += extra(row)
    result.overtimeHours += Math.round(row.overtimeHours * 100)
  }
  result.hours = (result.hours + result.overtimeHours) / 100
  result.overtimeHours /= 100
  result.days = new Set(rows.map((row) => row.date)).size
  result.pending = result.earned - result.received
  result.average = result.days ? Math.round(result.earned / result.days) : 0
  return result
}

export function sameWork(current: Work | undefined, reviewed: Work): boolean {
  return current !== undefined && (Object.keys(reviewed) as (keyof Work)[]).every((key) => current[key] === reviewed[key])
}

export function saveWork(ledger: Ledger, row: Work, initialReceived: number): Ledger {
  const existing = ledger.work.find((item) => item.id === row.id)
  const receipt = initialReceived ? ledger.payments.find((payment) => payment.id === row.id) : undefined
  if (receipt) {
    const allocation = receipt.allocations[0]
    if (sameWork(existing, row) && receipt.date === row.date && receipt.employerId === row.employerId &&
      receipt.amount === initialReceived && receipt.allocations.length === 1 &&
      allocation.workId === row.id && allocation.amount === initialReceived) return ledger
    throw new Error('invalidWork')
  }
  const allocated = receivedByWork(ledger.payments).get(row.id) ?? 0
  if (!validDate(row.date) || row.date > today() || !validHours(row.hours) || row.hours === 0 || !validHours(row.overtimeHours) ||
    !validPaise(row.baseWage) || !validPaise(row.overtimeRate) || !validPaise(earnings(row)) || !validPaise(initialReceived)) throw new Error('invalidWork')
  if (row.employerId && !ledger.employers.some((item) => item.id === row.employerId)) throw new Error('invalidEmployer')
  if (allocated + initialReceived > earnings(row) || (allocated > 0 && existing?.employerId !== row.employerId)) throw new Error('allocatedWork')
  const work = existing ? ledger.work.map((item) => item.id === row.id ? row : item) : [...ledger.work, row]
  const payments = initialReceived ? [...ledger.payments, {
    id: row.id, date: row.date, employerId: row.employerId, amount: initialReceived, method: '', notes: '',
    allocations: [{ workId: row.id, amount: initialReceived }],
  }] : ledger.payments
  return { ...ledger, work, payments }
}

export function deleteWork(ledger: Ledger, workId: string): Ledger {
  return { ...ledger, work: ledger.work.filter((row) => row.id !== workId), payments: ledger.payments.map((payment) => ({
    ...payment, allocations: payment.allocations.filter((row) => row.workId !== workId),
  })) }
}

export function allocatePayment(ledger: Ledger, payment: Omit<Payment, 'allocations'>, selectedWorkId?: string): Payment {
  if (!validDate(payment.date) || payment.date > today() || !validPaise(payment.amount) || payment.amount === 0) throw new Error('invalidPayment')
  if (payment.employerId && !ledger.employers.some((item) => item.id === payment.employerId)) throw new Error('invalidEmployer')
  const received = receivedByWork(ledger.payments)
  const available = ledger.work.filter((row) => row.employerId === payment.employerId && (!selectedWorkId || row.id === selectedWorkId))
    .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id))
  if (selectedWorkId && !available.length) throw new Error('noRecord')
  const allocations: Payment['allocations'] = []
  let unallocated = payment.amount
  for (const row of available) {
    const amount = Math.min(unallocated, earnings(row) - (received.get(row.id) ?? 0))
    if (amount > 0) allocations.push({ workId: row.id, amount })
    unallocated -= amount
    if (!unallocated) break
  }
  return { ...payment, allocations }
}

export function demoLedger(language: Locale): Ledger {
  const employer = { id: '00473a67-6b12-418f-97ca-c9da57208516', name: 'Patel Construction' }
  const ledger = emptyLedger()
  ledger.profile = { name: 'Ramesh Kumar', language, occupation: 'Construction worker', dailyWage: 70_000, standardHours: 8, overtimeRate: 10_000, employerId: employer.id, playback: true, notifications: false }
  ledger.employers = [employer]
  for (let offset = 1; offset <= 20; offset++) {
    const row: Work = { id: id(), date: shiftDate(today(), -offset), employerId: employer.id, project: 'Site A', hours: 8, baseWage: 70_000, overtimeHours: 0, overtimeRate: 10_000, notes: '' }
    const received = offset > 4 ? 70_000 : 0
    Object.assign(ledger, saveWork(ledger, row, received))
  }
  const datetime = `${shiftDate(today(), 2)}T09:00:00+05:30`
  ledger.reminders = [{ id: id(), title: 'Ask about pending wages', description: '', employerId: employer.id, amount: 280_000, datetime, completed: false }]
  return ledger
}
