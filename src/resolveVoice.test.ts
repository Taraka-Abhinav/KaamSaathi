import { describe, expect, it } from 'vitest'
import { demoLedger, receivedByWork, stats, today } from './ledger'
import type { Ledger } from './ledger'
import { resolveVoice } from './resolveVoice'
import { translator } from './strings'
import { parseIntent } from './voice/intent'

function session(locale: 'en-IN' | 'te-IN' = 'en-IN', initial = demoLedger(locale)) {
  let ledger: Ledger = initial
  return {
    get current() { return ledger },
    change(apply: (current: Ledger) => Ledger) { ledger = apply(ledger) },
    ask: (text: string) => resolveVoice(parseIntent(text, locale), {
      ledger, locale, t: translator(locale),
      mutate: async apply => { ledger = apply(ledger) },
      go() {}, setLanguage() {}, report() {},
    }),
  }
}

describe('voice confirmation and wage ledger integration', () => {
  it('previews both amounts, records the work and settles its balance without changing earnings', async () => {
    const book = session()
    const draft = await book.ask('I worked eight hours today. I earned 700 rupees but received only 400.')
    expect(draft.next).toBe('confirm')
    for (const amount of ['₹700', '₹400', '₹300']) expect(draft.message).toContain(amount)
    expect(book.current.work).toHaveLength(20)
    await draft.commit?.()
    const shift = book.current.work.find(row => row.date === today())!
    expect(stats([shift], receivedByWork(book.current.payments))).toMatchObject({ earned: 70_000, received: 40_000, pending: 30_000 })

    // The demo has older unpaid shifts for its fictional employer. Clear those
    // workdays in this test so the voice payment has one possible allocation.
    book.change(current => ({
      ...current, work: current.work.filter(row => row.date === today() || (receivedByWork(current.payments).get(row.id) ?? 0) > 0),
    }))
    const payment = await book.ask('My contractor paid the remaining 300 rupees today.')
    expect(payment.next).toBe('confirm')
    expect(receivedByWork(book.current.payments).get(shift.id)).toBe(40_000)
    await payment.commit?.()
    expect(stats([shift], receivedByWork(book.current.payments))).toMatchObject({ earned: 70_000, received: 70_000, pending: 0 })
  })

  it('asks only for the uncertain amount before confirming the work record', async () => {
    const book = session()
    const draft = await book.ask('I worked eight hours today and earned 700 rupees and was paid 400 or 500.')
    expect(draft.next).toBe('clarify')
    expect(draft.message).toMatch(/receive/)
    const resolved = await draft.continuation?.('400')
    expect(resolved?.next).toBe('confirm')
    expect(book.current.work).toHaveLength(20)
    await resolved?.commit?.()
    expect(book.current.work).toHaveLength(21)
  })

  it('disambiguates which employer made a payment and previews its allocation', async () => {
    const book = session()
    const shift = await book.ask('I worked eight hours today. I earned 700 rupees. Employer: No employer specified')
    await shift.commit?.()
    const request = await book.ask('I received 300 rupees.')
    expect(request.next).toBe('clarify')
    expect(request.message).toContain('Patel Construction')
    const preview = await request.continuation?.('No employer specified')
    expect(preview?.next).toBe('confirm')
    expect(preview?.message).toContain('₹300')
    const todayShift = book.current.work.find(row => row.date === today())!
    await preview?.commit?.()
    expect(receivedByWork(book.current.payments).get(todayShift.id)).toBe(30_000)
  })

  it('confirms in Telugu and rejects a stale correction before modifying the record', async () => {
    const book = session('te-IN')
    const draft = await book.ask('ఈరోజు 700 రూపాయలు సంపాదించాను. 400 రూపాయలు ఇచ్చారు.')
    expect(draft.next).toBe('confirm')
    expect(draft.message).toContain('ఇది సేవ్ చేయాలా?')
    await draft.commit?.()
    const correction = await book.ask("Change today's wage from 700 to 800.")
    expect(correction.next).toBe('confirm')
    book.change(current => ({ ...current, work: current.work.map(row => row.date === today() ? { ...row, notes: 'changed in another tab' } : row) }))
    await expect(correction.commit?.()).rejects.toThrow()
    expect(book.current.work.find(row => row.date === today())?.baseWage).toBe(70_000)
  })
})
