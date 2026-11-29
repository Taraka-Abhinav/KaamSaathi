import { describe, expect, it } from 'vitest'
import {
  advances, allocatePayment, deleteWork, demoLedger, earnings, emptyLedger, extra, money, periodRange,
  receivedByWork, saveWork, stats, status, today, validDate, validHours, validPaise,
} from './ledger'
import type { Ledger, Payment, Work } from './ledger'

const employer = { id: 'site-a', name: 'First site' }
const otherEmployer = { id: 'site-b', name: 'Second site' }
const ledger = (): Ledger => ({ ...emptyLedger(), employers: [employer, otherEmployer] })
const shift = (changes: Partial<Work> = {}): Work => ({
  id: 'shift-a', date: '2024-11-27', employerId: employer.id, project: '', hours: 8,
  baseWage: 70_000, overtimeHours: 0, overtimeRate: 0, notes: '', ...changes,
})
const receipt = (changes: Partial<Payment> = {}): Omit<Payment, 'allocations'> => ({
  id: 'payment', date: '2024-11-29', employerId: employer.id, amount: 30_000,
  method: 'cash', notes: '', ...changes,
})

describe('wage totals and payments', () => {
  it('clears ₹300 pending after full payment without increasing ₹700 earnings', () => {
    const work = shift()
    const partial = saveWork(ledger(), work, 40_000)
    const before = stats(partial.work, receivedByWork(partial.payments))
    expect(before).toMatchObject({ earned: 70_000, received: 40_000, pending: 30_000, days: 1 })
    expect(status(before.earned, before.received)).toBe('partial')

    const payment = allocatePayment(partial, receipt())
    expect(payment.allocations).toEqual([{ workId: work.id, amount: 30_000 }])
    const after = stats(partial.work, receivedByWork([...partial.payments, payment]))
    expect(after).toMatchObject({ earned: 70_000, received: 70_000, pending: 0, days: 1 })
    expect(status(after.earned, after.received)).toBe('paid')
  })

  it('allocates one cash receipt across the oldest shifts, preserving any advance', () => {
    const newer = shift({ id: 'newer', date: '2024-11-28', baseWage: 50_000 })
    const older = shift()
    const other = shift({ id: 'other', employerId: otherEmployer.id })
    const local = { ...ledger(), work: [newer, older, other] }
    const split = allocatePayment(local, receipt({ amount: 130_000 }))
    expect(split.allocations).toEqual([
      { workId: older.id, amount: 70_000 },
      { workId: newer.id, amount: 50_000 },
    ])
    expect(advances([split])).toBe(10_000)
    expect(stats(local.work, receivedByWork([split])).pending).toBe(70_000)
    expect(() => allocatePayment(local, receipt(), other.id)).toThrow('noRecord')
  })

  it('updates earned and outstanding totals after a valid edit', () => {
    const worker = shift()
    const saved = saveWork(ledger(), worker, 40_000)
    expect(() => saveWork(saved, { ...worker, baseWage: 30_000 }, 0)).toThrow('allocatedWork')
    expect(() => saveWork(saved, { ...worker, employerId: otherEmployer.id }, 0)).toThrow('allocatedWork')
    const edited = saveWork(saved, { ...worker, baseWage: 80_000 }, 0)
    expect(stats(edited.work, receivedByWork(edited.payments))).toMatchObject({
      earned: 80_000, received: 40_000, pending: 40_000,
    })
  })

  it('keeps receipts as unallocated advances after deleting a work record', () => {
    const worker = shift()
    const saved = saveWork(ledger(), worker, 40_000)
    const deleted = deleteWork(saved, worker.id)
    expect(deleted.work).toHaveLength(0)
    expect(deleted.payments[0]).toMatchObject({ amount: 40_000, allocations: [] })
    expect(advances(deleted.payments)).toBe(40_000)
  })

  it('recognises a retried work and receipt even after JSONB changes field order', () => {
    const ordered = shift()
    const fromCloud: Work = {
      id: ordered.id, date: ordered.date, employerId: ordered.employerId, baseWage: ordered.baseWage,
      overtimeRate: ordered.overtimeRate, overtimeHours: ordered.overtimeHours, hours: ordered.hours,
      project: ordered.project, notes: ordered.notes,
    }
    const saved = saveWork(ledger(), fromCloud, 10_000)
    expect(saveWork(saved, ordered, 10_000)).toBe(saved)
    expect(() => saveWork(saved, ordered, 20_000)).toThrow('invalidWork')
    expect(saved.payments).toHaveLength(1)
  })

  it('rounds overtime to the nearest paise and counts unique days', () => {
    const first = shift({ overtimeHours: 1.5, overtimeRate: 6667 })
    const second = shift({ id: 'same-day', hours: 2, baseWage: 34_000 })
    const third = shift({ id: 'another-day', date: '2024-11-28', baseWage: 25_000 })
    expect(extra(first)).toBe(10_001)
    expect(earnings(first)).toBe(80_001)
    expect(stats([first, second, third], new Map())).toEqual({
      earned: 139_001, received: 0, pending: 139_001, hours: 19.5, days: 2,
      overtime: 10_001, overtimeHours: 1.5, average: 69_501,
    })
  })

  it('builds the promised demo totals from work and payment records', () => {
    const demo = demoLedger('te-IN')
    expect(demo.profile?.language).toBe('te-IN')
    expect(stats(demo.work, receivedByWork(demo.payments))).toMatchObject({
      earned: 1_400_000, received: 1_120_000, pending: 280_000, days: 20,
    })
    expect(ledger().work).toHaveLength(0)
  })
})

describe('ledger input validation', () => {
  it('uses valid calendar dates and Kolkata period boundaries', () => {
    expect(validDate('2024-02-29')).toBe(true)
    expect(validDate('2025-02-29')).toBe(false)
    expect(validDate('0000-01-01')).toBe(false)
    const kolkataMonday = today(new Date('2026-11-29T18:40:00.000Z'))
    expect(kolkataMonday).toBe('2026-11-30')
    expect(periodRange('week', kolkataMonday)).toEqual(['2026-11-30', '2026-11-30'])
    expect(periodRange('month', kolkataMonday)).toEqual(['2026-11-01', '2026-11-30'])
  })

  it('rejects invalid work and payment inputs and formats paise in INR', () => {
    expect(validPaise(-1)).toBe(false)
    expect(validPaise(1.1)).toBe(false)
    expect(validHours(1.25)).toBe(true)
    expect(validHours(24.01)).toBe(false)
    expect(validHours(3.141)).toBe(false)
    expect(money(12_345_678)).toBe('₹1,23,456.78')
    expect(() => saveWork(ledger(), shift({ hours: 0 }), 0)).toThrow('invalidWork')
    expect(() => allocatePayment(ledger(), receipt({ amount: 0 }))).toThrow('invalidPayment')
  })
})
