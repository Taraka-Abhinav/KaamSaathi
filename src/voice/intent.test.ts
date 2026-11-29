import { describe, expect, it } from 'vitest'
import { voiceCopy } from '../i18n/voice'
import { locales } from '../i18n'
import { extractDate, parseChoice, parseIntent, selectLanguage, validateIntent } from './intent'
import { extractHours, extractMoney } from './numbers'

const now = new Date('2026-11-28T21:00:00Z')

describe('deterministic voice commands', () => {
  it('extracts spoken hours and separates earnings from payments', () => {
    const result = parseIntent('I worked eight hours today. I earned seven hundred rupees but received only four hundred.', 'en-IN', now)
    expect(result).toMatchObject({
      intent: 'RECORD_WORK', confidence: null, requires_confirmation: true,
      data: { date: '2026-11-29', workingHours: 8, baseWagePaise: 70_000, receivedPaise: 40_000 },
    })
    expect(validateIntent(result)).toEqual(result)
  })

  it('extracts Hindi and Telugu work with mixed input and native digits', () => {
    expect(parseIntent('Aaj 700 rupees ka kaam kiya, 400 mila.', 'hi-IN', now).data).toMatchObject({ baseWagePaise: 70_000, receivedPaise: 40_000 })
    expect(parseIntent('Aaj 700 rupees ka kaam kiya, 700 mila.', 'hi-IN', now).data).toMatchObject({ baseWagePaise: 70_000, receivedPaise: 70_000 })
    expect(parseIntent('ఈరోజు ౭౦౦ రూపాయలు సంపాదించాను. ౪౦౦ రూపాయలు ఇచ్చారు.', 'te-IN', now).data).toMatchObject({
      date: '2026-11-29', baseWagePaise: 70_000, receivedPaise: 40_000,
    })
  })

  it('does not infer a payment amount from time, dates, alternatives or a negative amount', () => {
    for (const text of ['Received payment today at 5 pm', 'Received 700 or 1,700', 'Received -300', 'Received 2026-11-28']) {
      const result = parseIntent(text, 'en-IN', now)
      expect(result).toMatchObject({ intent: 'RECORD_PAYMENT', missing_fields: ['amountPaise'] })
      expect(result.data.amountPaise).toBeUndefined()
    }
  })

  it('separates edits, payments and reminders from work', () => {
    expect(parseIntent('Change today’s wage from 700 to 800.', 'en-IN', now)).toMatchObject({
      intent: 'EDIT_RECORD', data: { date: '2026-11-29', baseWagePaise: 80_000 },
    })
    expect(parseIntent('My contractor paid the remaining 300 rupees today.', 'en-IN', now)).toMatchObject({
      intent: 'RECORD_PAYMENT', data: { amountPaise: 30_000 },
    })
    expect(parseIntent('Remind me on Friday at 5 pm to ask for the pending 1,500 rupees.', 'en-IN', now)).toMatchObject({
      intent: 'CREATE_REMINDER', data: { date: '2026-12-04', time: '17:00', amountPaise: 150_000 },
    })
  })

  it.each(locales)('accepts the displayed examples in $id', ({ id }) => {
    const copy = voiceCopy(id)
    expect(parseIntent(copy.exampleWork, id, now).intent).toBe('RECORD_WORK')
    expect(parseIntent(copy.examplePending, id, now).intent).toBe('CHECK_PENDING_WAGES')
    expect(parseIntent(copy.examplePayment, id, now).intent).toBe('RECORD_PAYMENT')
    expect(parseIntent(copy.exampleReport, id, now)).toMatchObject({ intent: 'CHECK_TOTAL_EARNINGS', data: { period: 'month' } })
  })

  it('requires a standalone explicit choice and a single language', () => {
    expect(parseChoice('हाँ', 'hi-IN')).toBe(true)
    expect(parseChoice('కాదు', 'te-IN')).toBe(false)
    expect(parseChoice('yes, but use 900', 'en-IN')).toBeNull()
    expect(selectLanguage('Please switch to తెలుగు')).toBe('te-IN')
    expect(selectLanguage('Telugu or Tamil')).toBeUndefined()
  })

  it('reads Indian grouping, paise, and working hours without rounding', () => {
    expect(extractMoney('₹1,25,000.25')).toBe(12_500_025)
    expect(extractMoney('நானூறு ரூபாய்')).toBe(40_000)
    expect(extractMoney('700 or 1700')).toBeUndefined()
    expect(extractMoney('negative seven hundred')).toBeUndefined()
    expect(extractHours('आठ घंटे')).toBe(8)
    expect(extractHours('25')).toBeUndefined()
  })

  it('rejects invalid dates, foreign data, negative values and fabricated score values', () => {
    const parsed = parseIntent('I got 300 rupees', 'en-IN', now)
    expect(extractDate('2026-02-29', now)).toBeUndefined()
    expect(extractDate('29/11/2026', now)).toBe('2026-11-29')
    expect(validateIntent({ ...parsed, confidence: 5 })).toBeUndefined()
    expect(validateIntent({ ...parsed, data: { amountPaise: -100 } })).toBeUndefined()
    expect(validateIntent({ ...parsed, data: { employer: 'Demo', owner: 'someone-else' } })).toBeUndefined()
    expect(validateIntent({ ...parsed, requires_confirmation: false })?.requires_confirmation).toBe(true)
  })
})
