import { addEmployer } from './Account'
import { commitPayment } from './Records'
import { locales } from './i18n'
import {
  advances, allocatePayment, deleteWork, earnings, extra, id, inRange, periodRange,
  receivedByWork, sameWork, saveWork, stats, today, validHours, validPaise,
} from './ledger'
import type { Ledger, Period, Profile, Work } from './ledger'
import { dateText, employerName, errText, m } from './ui'
import type { Page } from './ui'
import { extractDate, extractTime, findField } from './voice/intent'
import type { VoiceData, VoiceIntent } from './voice/intent'
import { extractHours, extractMoney } from './voice/numbers'
import { prompt } from './voice/prompts'
import type { VoiceReply } from './voice/VoiceAssistant'

type Context = Pick<Page, 'ledger' | 't' | 'locale' | 'mutate' | 'go'> & {
  setLanguage: (language: VoiceIntent['language']) => void | Promise<void>
  report: (period?: Period) => void
}

type Session = { data: VoiceData; c: Context; ask: (message: string, patch: (answer: string) => Partial<VoiceData> | undefined) => VoiceReply }

function isMoney(value: number | undefined): value is number {
  return value !== undefined && validPaise(value)
}

function isHours(value: number | undefined): value is number {
  return value !== undefined && validHours(value) && value > 0
}

function numberChoice(answer: string, total: number) {
  const amount = extractMoney(answer)
  const value = (amount ?? 0) / 100
  return Number.isInteger(value) && value > 0 && value <= total ? value - 1 : undefined
}

function selectEmployer(name: string, choices: (string | null)[], { ledger, t }: Context) {
  return choices.find(candidate => employerName(ledger.employers, candidate, t).normalize('NFKC').toLowerCase() === name.normalize('NFKC').trim().toLowerCase())
}

function employerPrompt({ ask, c }: Session, choices = [...c.ledger.employers.map(item => item.id), null]) {
  const label = (candidate: string | null) => employerName(c.ledger.employers, candidate, c.t)
  const message = [prompt(c.locale, 'employer'), ...choices.map((candidate, index) => `${index + 1}. ${label(candidate)}`)].join('\n')
  return ask(message, (answer) => {
    const choice = numberChoice(answer, choices.length)
    const employer = choice === undefined ? selectEmployer(answer, choices, c) : choices[choice]
    return employer === undefined ? undefined : { employer: label(employer) }
  })
}

function confirm(c: Context, message: string, apply: (ledger: Ledger) => Ledger, success: string): VoiceReply {
  return {
    message,
    next: 'confirm',
    commit: async () => {
      await c.mutate(apply)
      return success
    },
  }
}

const similar = (left: Work, right: Work) => left.date === right.date && left.employerId === right.employerId &&
  left.baseWage === right.baseWage && left.hours === right.hours && left.overtimeHours === right.overtimeHours

function workSummary(row: Work, received: number, { locale, ledger, t }: Context) {
  const amt = (value: number) => m(value, locale)
  const num = new Intl.NumberFormat(locale)
  const time = `${t('hours')} ${num.format(row.hours)} ${t('hoursUnit')}`
  const overtime = row.overtimeHours
    ? ` · ${t('overtime')} ${num.format(row.overtimeHours)} ${t('hoursUnit')} · ${amt(extra(row))}` : ''
  return `${dateText(row.date, locale, { dateStyle: 'long' })} · ${employerName(ledger.employers, row.employerId, t)}\n${time}${overtime}\n${t('wage')} ${amt(row.baseWage)} · ${t('total')} ${amt(earnings(row))}\n${t('received')} ${amt(received)} · ${t('pending')} ${amt(earnings(row) - received)}`
}

function recordWork(session: Session, missing: string[]): VoiceReply {
  const { data, c, ask } = session
  const { ledger, locale, t } = c
  const date = data.date ?? today()
  if (date > today() || missing.includes('date')) return ask(prompt(locale, 'workDate'), answer => {
    const chosen = extractDate(answer)
    return chosen && chosen <= today() ? { date: chosen } : undefined
  })
  const hours = data.workingHours ?? ledger.profile?.standardHours
  if (!isHours(hours) || missing.includes('workingHours')) return ask(prompt(locale, 'hours'), answer => {
    const workingHours = extractHours(answer)
    return isHours(workingHours) ? { workingHours } : undefined
  })
  const baseWage = data.baseWagePaise ?? ledger.profile?.dailyWage
  if (!isMoney(baseWage) || missing.includes('baseWagePaise')) return ask(prompt(locale, 'wage'), answer => {
    const baseWagePaise = extractMoney(answer)
    return isMoney(baseWagePaise) ? { baseWagePaise } : undefined
  })
  const overtimeHours = data.overtimeHours ?? 0
  if (missing.includes('overtimeHours') || (!overtimeHours && !!data.overtimeEarningsPaise)) {
    return ask(prompt(locale, 'overtimeHours'), answer => {
      const value = extractHours(answer)
      return isHours(value) ? { overtimeHours: value } : undefined
    })
  }
  const statedOvertime = data.overtimeEarningsPaise
  const derivedRate = overtimeHours && statedOvertime !== undefined ? Math.round(statedOvertime / overtimeHours) : undefined
  const overtimeRate = data.overtimeRatePaise ?? derivedRate ?? ledger.profile?.overtimeRate ?? 0
  if (overtimeHours && (!validPaise(overtimeRate) || missing.includes('overtimeRatePaise')
    || (data.overtimeRatePaise === undefined && derivedRate === undefined && !overtimeRate))) {
    return ask(prompt(locale, 'overtimeRate'), answer => {
      const overtimeRatePaise = extractMoney(answer)
      return isMoney(overtimeRatePaise) ? { overtimeRatePaise } : undefined
    })
  }
  if (overtimeHours + hours > 24) return ask(prompt(locale, 'hours'), answer => {
    const workingHours = extractHours(answer)
    return isHours(workingHours) && workingHours + overtimeHours <= 24 ? { workingHours } : undefined
  })
  const allEmployers = [...ledger.employers.map(item => item.id), null]
  const employerId = data.employer === undefined ? ledger.profile?.employerId ?? null : selectEmployer(data.employer, allEmployers, c)
  if (employerId === undefined) return employerPrompt(session, allEmployers)
  const row: Work = { id: id(), date, employerId, project: '', hours, baseWage, overtimeHours, overtimeRate, notes: '' }
  if (statedOvertime !== undefined && extra(row) !== statedOvertime) return ask(prompt(locale, 'overtimeRate'), answer => {
    const overtimeRatePaise = extractMoney(answer)
    return isMoney(overtimeRatePaise) ? { overtimeRatePaise, overtimeEarningsPaise: undefined } : undefined
  })
  const received = data.receivedPaise ?? 0
  if (!validPaise(received) || received > earnings(row) || missing.includes('receivedPaise')) {
    return ask(prompt(locale, 'received'), answer => {
      const receivedPaise = extractMoney(answer)
      return isMoney(receivedPaise) && receivedPaise <= earnings(row) ? { receivedPaise } : undefined
    })
  }
  const matches = ledger.work.filter(item => similar(item, row)).map(item => item.id)
  const message = [
    workSummary(row, received, c), data.baseWagePaise === undefined && prompt(locale, 'defaultWage'),
    !!matches.length && t('duplicates'), prompt(locale, 'accepted'),
  ].filter(Boolean).join('\n')
  return confirm(c, message, current => {
    if (current.work.some(item => item.id !== row.id && similar(item, row) && !matches.includes(item.id))) throw new Error('duplicates')
    return saveWork(current, row, received)
  }, `${t('workSaved')} ${t('pending')} ${m(earnings(row) - received, locale)}.`)
}

function recordPayment(session: Session, missing: string[]): VoiceReply {
  const { data, c, ask } = session
  const { ledger, locale, t } = c
  const amount = data.amountPaise
  if (!isMoney(amount) || amount === 0 || missing.includes('amountPaise')) return ask(prompt(locale, 'received'), answer => {
    const amountPaise = extractMoney(answer)
    return isMoney(amountPaise) && amountPaise > 0 ? { amountPaise } : undefined
  })
  const date = data.date ?? today()
  if (date > today() || missing.includes('date')) return ask(`${t('payments')} · ${t('date')}?`, answer => {
    const chosen = extractDate(answer)
    return chosen && chosen <= today() ? { date: chosen } : undefined
  })
  const received = receivedByWork(ledger.payments)
  const pending = ledger.work.filter(row => earnings(row) > (received.get(row.id) ?? 0))
  const listed = [...ledger.employers.map(item => item.id), null]
  const withPending = [...new Set(pending.map(row => row.employerId))]
  const employerId = data.employer === undefined
    ? withPending.length === 1 ? withPending[0] : withPending.length ? undefined : ledger.profile?.employerId ?? (listed.length === 1 ? null : undefined)
    : selectEmployer(data.employer, listed, c)
  if (employerId === undefined) return employerPrompt(session, data.employer !== undefined || withPending.length === 0 ? listed : withPending)
  const payment = allocatePayment(ledger, { id: id(), date, employerId, amount, notes: '', method: '' })
  const advance = advances([payment])
  const rows = payment.allocations.map(({ workId, amount }) => {
    const row = pending.find(item => item.id === workId)!
    return `${dateText(row.date, locale, { dateStyle: 'long' })} · ${m(amount, locale)}`
  })
  const message = [
    `${t('payments')} ${m(amount, locale)} · ${dateText(date, locale, { dateStyle: 'long' })} · ${employerName(ledger.employers, employerId, t)}`,
    !!rows.length && `${t('allocated')}\n${rows.join('\n')}`,
    advance > 0 && `${t('advances')} ${m(advance, locale)}`,
    prompt(locale, 'accepted'),
  ].filter(Boolean).join('\n')
  return confirm(c, message, current => commitPayment(current, payment), t('paymentSaved'))
}

function changeWork(session: Session, remove: boolean, selected?: string): VoiceReply {
  const { data, c, ask } = session
  const { ledger, locale, t } = c
  if (!data.date) return ask(prompt(locale, 'workDate'), answer => {
    const date = extractDate(answer)
    return date ? { date } : undefined
  })
  const rows = ledger.work.filter(row => row.date === data.date && (!data.employer || employerName(ledger.employers, row.employerId, t).toLowerCase() === data.employer.toLowerCase()))
  if (!rows.length) return { message: t('noRecord') }
  let update: Partial<Work> = {}
  if (!remove && data.field === 'hours') {
    if (!isHours(data.workingHours)) return ask(prompt(locale, 'hours'), answer => {
      const workingHours = extractHours(answer)
      return isHours(workingHours) ? { workingHours } : undefined
    })
    update = { hours: data.workingHours }
  } else if (!remove && data.field === 'overtime') {
    if (isMoney(data.overtimeRatePaise)) update = { overtimeRate: data.overtimeRatePaise }
    else if (data.overtimeHours !== undefined && validHours(data.overtimeHours)) update = { overtimeHours: data.overtimeHours }
    else return ask(prompt(locale, 'overtimeHours'), answer => {
      const overtimeHours = extractHours(answer)
      return overtimeHours !== undefined && validHours(overtimeHours) ? { overtimeHours } : undefined
    })
  } else if (!remove) {
    if (!isMoney(data.baseWagePaise)) return ask(prompt(locale, 'wage'), answer => {
      const baseWagePaise = extractMoney(answer)
      return isMoney(baseWagePaise) ? { baseWagePaise } : undefined
    })
    update = { baseWage: data.baseWagePaise }
  }
  const received = receivedByWork(ledger.payments)
  if (!selected && rows.length > 1) {
    const options = rows.map((row, index) => {
      const name = employerName(ledger.employers, row.employerId, t)
      return `${index + 1}. ${[name, row.project, m(earnings(row), locale), `${row.hours} ${t('hoursUnit')}`].filter(Boolean).join(' · ')}`
    })
    const message = [prompt(locale, 'record'), ...options].join('\n')
    const reply: VoiceReply = { message, next: 'clarify', continuation: async answer => {
      const chosen = numberChoice(answer, rows.length)
      return chosen === undefined ? reply : changeWork(session, remove, rows[chosen].id)
    } }
    return reply
  }
  const row = rows.find(item => item.id === selected) ?? rows[0]
  const allocated = received.get(row.id) ?? 0
  const requireUnchanged = (current: Ledger) => {
    if (!sameWork(current.work.find(item => item.id === row.id), row) || (receivedByWork(current.payments).get(row.id) ?? 0) !== allocated) {
      throw new Error('allocatedWork')
    }
  }
  if (remove) return confirm(c, `${t('deleteWork')}\n${workSummary(row, allocated, c)}\n${t('deleteWorkDesc')}`, current => {
    requireUnchanged(current)
    return deleteWork(current, row.id)
  }, t('removed'))
  const reviewed = { ...row, ...update }
  if (reviewed.hours + reviewed.overtimeHours > 24 || !validPaise(earnings(reviewed))) return { message: t('invalidWork') }
  if (allocated > earnings(reviewed)) return { message: t('allocatedWork') }
  const previous = `${t('edit')} · ${t('total')} ${m(earnings(row), locale)} → ${m(earnings(reviewed), locale)}`
  return confirm(c, `${previous}\n${workSummary(reviewed, allocated, c)}\n${prompt(locale, 'accepted')}`, current => {
    requireUnchanged(current)
    return saveWork(current, reviewed, 0)
  }, t('saved'))
}

function createReminder(session: Session, missing: string[]): VoiceReply {
  const { data, c, ask } = session
  const { ledger, locale, t } = c
  const date = data.date
  if (!date || date < today()) return ask(prompt(locale, 'reminderDate'), answer => {
    const date = extractDate(answer, undefined, true)
    return date && date >= today() ? { date, time: extractTime(answer) } : undefined
  })
  const datetime = `${date}T${data.time ?? '09:00'}:00+05:30`
  if (Date.parse(datetime) < Date.now() || missing.includes('time')) return ask(prompt(locale, 'reminderTime'), answer => {
    const time = extractTime(answer)
    return time && Date.parse(`${date}T${time}:00+05:30`) > Date.now() ? { time } : undefined
  })
  const title = data.text?.trim()
  if (!title) return ask(t('reminderTitle'), answer => answer.trim() ? { text: answer.trim().slice(0, 300) } : undefined)
  const employerId = data.employer === undefined ? ledger.profile?.employerId ?? null : selectEmployer(data.employer, [...ledger.employers.map(item => item.id), null], c)
  if (employerId === undefined) return employerPrompt(session)
  const reminder = { id: id(), title: title.slice(0, 120), description: title.length > 120 ? title.slice(0, 300) : '', datetime, employerId, amount: data.amountPaise ?? null, completed: false }
  const message = `${dateText(datetime, locale, { dateStyle: 'long', timeStyle: 'short' })} · ${employerName(ledger.employers, employerId, t)}\n${title}${reminder.amount !== null ? ` · ${m(reminder.amount, locale)}` : ''}\n${prompt(locale, 'accepted')}`
  return confirm(c, message, current => current.reminders.some(item => item.id === reminder.id) ? current : { ...current, reminders: [...current.reminders, reminder] }, t('saved'))
}

function updateProfile(session: Session): VoiceReply {
  const { data, c, ask } = session
  const { ledger, locale, t } = c
  const field = data.field
  const profile = ledger.profile
  if (!profile) return { message: t('profile'), action: { label: t('profile'), run: () => c.go('profile') } }
  if (!field) return ask(prompt(locale, 'profileField'), answer => {
    const field = findField(answer)
    return field ? { field } : undefined
  })
  let change: Partial<Profile>
  let detail: string
  if (field === 'name' || field === 'occupation') {
    const text = data.text?.trim()
    if (!text || text.length > 120) return ask(prompt(locale, field === 'name' ? 'profileName' : 'profileOccupation'),
      answer => answer.trim().length <= 120 ? { text: answer.trim() } : undefined)
    change = { [field]: text }
    detail = `${t(field)} ${text}`
  } else if (field === 'hours') {
    if (!isHours(data.workingHours)) return ask(prompt(locale, 'hours'), answer => {
      const workingHours = extractHours(answer)
      return isHours(workingHours) ? { workingHours } : undefined
    })
    change = { standardHours: data.workingHours }
    detail = `${t('hours')} ${data.workingHours} ${t('hoursUnit')}`
  } else {
    if (!isMoney(data.amountPaise)) return ask(prompt(locale, field === 'wage' ? 'wage' : 'overtimeRate'), answer => {
      const amountPaise = extractMoney(answer)
      return isMoney(amountPaise) ? { amountPaise } : undefined
    })
    change = field === 'wage' ? { dailyWage: data.amountPaise } : { overtimeRate: data.amountPaise }
    detail = `${t(field === 'wage' ? 'dailyWage' : 'rate')} ${m(data.amountPaise, locale)}`
  }
  const keys = Object.keys(change) as (keyof Profile)[]
  return confirm(c, `${detail}\n${prompt(locale, 'accepted')}`, current => {
    if (!current.profile || keys.some(key => current.profile?.[key] !== profile[key])) throw new Error('invalidWork')
    return { ...current, profile: { ...current.profile, ...change } }
  }, t('saved'))
}

export async function resolveVoice(intent: VoiceIntent, c: Context): Promise<VoiceReply> {
  const { data } = intent
  const { locale, t, ledger } = c
  const ask: Session['ask'] = (message, patch) => {
    const response: VoiceReply = { message, next: 'clarify', continuation: async (answer) => {
      const updated = patch(answer)
      if (!updated) return response
      return resolveVoice({
        ...intent, data: { ...data, ...updated },
        missing_fields: intent.missing_fields.filter(field => !Object.hasOwn(updated, field)),
      }, c)
    } }
    return response
  }
  const session = { data, c, ask }
  try {
    switch (intent.intent) {
      case 'RECORD_WORK': return recordWork(session, intent.missing_fields)
      case 'RECORD_PAYMENT': return recordPayment(session, intent.missing_fields)
      case 'EDIT_RECORD': return changeWork(session, false)
      case 'DELETE_RECORD': return changeWork(session, true)
      case 'CREATE_REMINDER': return createReminder(session, intent.missing_fields)
      case 'UPDATE_PROFILE': return updateProfile(session)
      case 'ADD_EMPLOYER': {
        const name = data.employer
        if (!name) return ask(prompt(locale, 'employerName'), answer => answer.trim() && answer.trim().length <= 120 ? { employer: answer.trim() } : undefined)
        return confirm(c, `${t('addEmployer')} · ${name}\n${prompt(locale, 'accepted')}`, current => addEmployer(current, name), t('saved'))
      }
      case 'CHANGE_LANGUAGE': {
        if (!data.language) return { message: t('chooseLanguage') }
        await c.setLanguage(data.language)
        return { message: locales.find(item => item.id === data.language)?.name ?? t('language'), language: data.language }
      }
      case 'ASK_FOR_HELP': return { message: prompt(locale, 'unknown'), action: { label: t('help'), run: () => c.go('help') } }
      case 'CONFIRM_ACTION':
      case 'CANCEL_ACTION': return { message: prompt(locale, 'chooseAction') }
      case 'UNKNOWN_INTENT': return { message: prompt(locale, 'unknown') }
    }
    const period = data.period ?? (intent.intent === 'GENERATE_REPORT' ? 'month' : 'all')
    const range = periodRange(period)
    const received = receivedByWork(ledger.payments)
    const rows = ledger.work.filter(row => inRange(row.date, range))
    const summary = stats(rows, received)
    const number = new Intl.NumberFormat(locale)
    const report = { label: t('reports'), run: () => c.report(period) }
    if (intent.intent === 'CHECK_PENDING_WAGES') {
      const groups = new Map<string | null, number>()
      for (const row of rows) {
        const unpaid = earnings(row) - (received.get(row.id) ?? 0)
        if (unpaid > 0) groups.set(row.employerId, (groups.get(row.employerId) ?? 0) + unpaid)
      }
      const breakdown = groups.size > 1 ? '\n' + [...groups].map(([employer, value]) => `${employerName(ledger.employers, employer, t)} · ${m(value, locale)}`).join('\n') : ''
      return { message: `${t('pending')} ${m(summary.pending, locale)}${breakdown}` }
    }
    if (intent.intent === 'CHECK_ATTENDANCE') return { message: `${t(period)} · ${t('days')} ${number.format(summary.days)}` }
    if (intent.intent === 'CHECK_WORKING_HOURS') return { message: `${t(period)} · ${t('hours')} ${number.format(summary.hours)} ${t('hoursUnit')}` }
    if (intent.intent === 'CHECK_OVERTIME') return { message: `${t(period)} · ${t('overtime')} ${number.format(summary.overtimeHours)} ${t('hoursUnit')} · ${m(summary.overtime, locale)}` }
    return { message: `${t(period)} · ${t('total')} ${m(summary.earned, locale)}\n${t('received')} ${m(summary.received, locale)} · ${t('pending')} ${m(summary.pending, locale)}`, action: report }
  } catch (error) {
    return { message: errText(error, t) }
  }
}
