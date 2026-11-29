import { isLocale, type Locale } from '../i18n/index'
import { amountToken, currency, hourUnit, integerPaise, normalize, numericWords } from './numbers'

export const intentNames = [
  'RECORD_WORK', 'RECORD_PAYMENT', 'CHECK_PENDING_WAGES', 'CHECK_TOTAL_EARNINGS',
  'CHECK_ATTENDANCE', 'CHECK_WORKING_HOURS', 'CHECK_OVERTIME', 'EDIT_RECORD',
  'DELETE_RECORD', 'GENERATE_REPORT', 'CREATE_REMINDER', 'CHANGE_LANGUAGE',
  'UPDATE_PROFILE', 'ADD_EMPLOYER', 'CONFIRM_ACTION', 'CANCEL_ACTION',
  'ASK_FOR_HELP', 'UNKNOWN_INTENT',
] as const

export type IntentName = typeof intentNames[number]
export type VoicePeriod = 'today' | 'week' | 'month' | 'all'
export type VoiceField = 'name' | 'occupation' | 'wage' | 'hours' | 'overtime'

export interface VoiceData {
  date?: string
  employer?: string
  workingHours?: number
  baseWagePaise?: number
  overtimeHours?: number
  overtimeRatePaise?: number
  overtimeEarningsPaise?: number
  amountPaise?: number
  receivedPaise?: number
  language?: Locale
  period?: VoicePeriod
  time?: string
  text?: string
  field?: VoiceField
}

export interface VoiceIntent {
  intent: IntentName
  language: Locale
  data: VoiceData
  missing_fields: string[]
  requires_confirmation: boolean
  confidence: number | null
}

const confirmIntents: IntentName[] = ['RECORD_WORK', 'RECORD_PAYMENT', 'EDIT_RECORD', 'DELETE_RECORD', 'CREATE_REMINDER', 'UPDATE_PROFILE', 'ADD_EMPLOYER']
const moneyKeys = ['baseWagePaise', 'overtimeRatePaise', 'overtimeEarningsPaise', 'amountPaise', 'receivedPaise'] as const
const fields = ['name', 'occupation', 'wage', 'hours', 'overtime']
const periods = ['today', 'week', 'month', 'all']

export function validDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value < '1900-01-01') return false
  const parsed = new Date(`${value}T00:00:00Z`)
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
}

const dataValidators = {
  date: validDate,
  employer: (value: unknown) => typeof value === 'string' && value.trim().length > 0 && value.length <= 120,
  workingHours: (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 24,
  overtimeHours: (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 24,
  language: isLocale,
  period: (value: unknown) => typeof value === 'string' && periods.includes(value),
  time: (value: unknown) => typeof value === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value),
  text: (value: unknown) => typeof value === 'string' && value.trim().length > 0 && value.length <= 300,
  field: (value: unknown) => typeof value === 'string' && fields.includes(value),
  ...Object.fromEntries(moneyKeys.map(key => [key, (value: unknown) =>
    typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= 1_000_000_000])),
} satisfies Record<string, (value: unknown) => boolean>

function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

export function validateIntent(value: unknown): VoiceIntent | undefined {
  if (!isObject(value) || !intentNames.includes(value.intent as IntentName) || !isLocale(value.language)) return
  if (Object.keys(value).some(key => !['intent', 'language', 'data', 'missing_fields', 'requires_confirmation', 'confidence'].includes(key))) return
  if (!isObject(value.data) || !Array.isArray(value.missing_fields)) return
  const validators: Record<string, (field: unknown) => boolean> = dataValidators
  if (Object.entries(value.data).some(([key, field]) => !Object.hasOwn(validators, key) || !validators[key](field))) return
  if (value.missing_fields.some(key => typeof key !== 'string' || !Object.hasOwn(validators, key))) return
  if (value.confidence !== null && (typeof value.confidence !== 'number' || !Number.isFinite(value.confidence) || value.confidence < 0 || value.confidence > 1)) return
  if (typeof value.requires_confirmation !== 'boolean') return
  return { ...(value as unknown as VoiceIntent), requires_confirmation: confirmIntents.includes(value.intent as IntentName) }
}

const languageNames: readonly [Locale, RegExp][] = [
  ['en-IN', /\benglish\b|अंग्रेज़ी|अंग्रेजी|इंग्रजी|ఇంగ్లీష్|ஆங்கிலம்|ইংরেজি/iu],
  ['hi-IN', /\bhindi\b|हिन्दी|हिंदी|హిందీ|இந்தி|হিন্দি/iu],
  ['te-IN', /\btelugu\b|తెలుగు|तेलुगू|तेलुगु|தெலுங்கு|তেলুগু/iu],
  ['ta-IN', /\btamil\b|தமிழ்|तमिल|తమిళం|তামিল/iu],
  ['mr-IN', /\bmarathi\b|मराठी|మరాఠీ|மராத்தி|মারাঠি/iu],
  ['bn-IN', /\b(?:bengali|bangla)\b|বাংলা|बंगाली|बांग्ला|బెంగాలీ|வங்காளம்/iu],
]
export function selectLanguage(text: string): Locale | undefined {
  const matches = languageNames.filter(([, pattern]) => pattern.test(text))
  if (matches.length === 1) return matches[0][0]
}

const yes = /^(?:yes|yep|yeah|yes please|confirm|confirmed|save|save it|go ahead|okay|ok|haan|han|ha|हाँ|हां|जी हाँ|हो|होय|అవును|సరే|ஆம்|ஆமாம்|சரி|হ্যাঁ|হাঁ|ঠিক আছে)[!.।\s]*$/iu
const no = /^(?:no|no thanks|nope|cancel|cancel it|stop|nahi|नहीं|नही|रद्द|नको|नाही|కాదు|వద్దు|రద్దు|இல்லை|வேண்டாம்|ரத்து|না|বাতিল)[!.।\s]*$/iu
export function parseChoice(text: string, _locale?: Locale): boolean | null {
  const input = normalize(text)
  if (yes.test(input)) return true
  if (no.test(input)) return false
  return null
}

const istFormatter = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' })
const todayWords = /\btoday\b|\baaj\b|आज|ఈరోజు|ఈ రోజు|இன்று|இன்னைக்கு|আজ/iu
const yesterdayWords = /\byesterday\b|बीते कल|कल काम किया|काल|నిన్న|நேற்று|গতকাল/iu
const tomorrowWords = /\btomorrow\b|आने वाले कल|उद्या|రేపు|நாளை|আগামীকাল/iu
const weekdayWords = [
  /\bsunday\b|रविवार|ఆదివారం|ஞாயிறு|রবিবার/iu,
  /\bmonday\b|सोमवार|సోమవారం|திங்கள்|সোমবার/iu,
  /\btuesday\b|मंगलवार|मंगळवार|మంగళవారం|செவ்வாய்|মঙ্গলবার/iu,
  /\bwednesday\b|बुधवार|బుధవారం|புதன்|বুধবার/iu,
  /\bthursday\b|गुरुवार|गुरूवार|గురువారం|வியாழன்|বৃহস্পতিবার/iu,
  /\bfriday\b|शुक्रवार|శుక్రవారం|வெள்ளி|শুক্রবার/iu,
  /\bsaturday\b|शनिवार|శనివారం|சனி|শনিবার/iu,
]

export function extractDate(text: string, referenceTime = new Date(), future = false): string | undefined {
  const normalized = normalize(text)
  const explicit = normalized.match(/\b\d{4}-\d{2}-\d{2}\b/)
  if (explicit) return validDate(explicit[0]) ? explicit[0] : undefined
  const dayFirst = normalized.match(/\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})\b/)
  if (dayFirst) {
    const value = `${dayFirst[3]}-${dayFirst[2].padStart(2, '0')}-${dayFirst[1].padStart(2, '0')}`
    return validDate(value) ? value : undefined
  }
  const date = new Date(`${istFormatter.format(referenceTime)}T00:00:00Z`)
  const contextDay = /^(?:कल|কাল|kal)\s*[.!]?$/iu.test(normalized)
  if (yesterdayWords.test(normalized) || (contextDay && !future)) date.setUTCDate(date.getUTCDate() - 1)
  else if (tomorrowWords.test(normalized) || (contextDay && future)) date.setUTCDate(date.getUTCDate() + 1)
  else if (!todayWords.test(normalized)) {
    const day = weekdayWords.findIndex(pattern => pattern.test(normalized))
    if (day === -1) return
    let offset = future ? (day - date.getUTCDay() + 7) % 7 : -((date.getUTCDay() - day + 7) % 7)
    if (/\bnext\b/iu.test(text) && offset <= 0) offset += 7
    if (/\blast\b/iu.test(text) && offset >= 0) offset -= 7
    date.setUTCDate(date.getUTCDate() + offset)
  }
  return Number.isFinite(date.getTime()) ? date.toISOString().slice(0, 10) : undefined
}

const explicitTime = /(?:\b(?:at|by|around)\s+|\b)(\d{1,2})(?::([0-5]\d))?\s*([ap]\.?m\.?)\b|\b([01]?\d|2[0-3]):([0-5]\d)\b/iu

export function extractTime(text: string) {
  const input = numericWords(text).replace(/(?:शाम|संध्याकाळी)\s*(\d{1,2})(?::([0-5]\d))?(?:\s*बजे|\s*वाजता)?/giu,
    (_, hours: string, minutes?: string) => `${hours}:${minutes ?? '00'} pm`)
  const match = input.match(explicitTime)
  if (!match) return
  const hour = Number(match[1] ?? match[4])
  if (match[3] && (hour < 1 || hour > 12)) return
  const clockHour = match[3] ? (hour % 12) + (match[3].toLowerCase().startsWith('p') ? 12 : 0) : hour
  return `${String(clockHour).padStart(2, '0')}:${match[2] ?? match[5] ?? '00'}`
}

const week = /\b(?:this week|weekly)\b|इस हफ़्ते|इस हफ्ते|इस सप्ताह|या आठवड्या|ఈ వారం|வாரம்|இந்த வார|এই সপ্তাহ/iu
const month = /\b(?:this month|monthly)\b|इस महीने|इस माह|या महिन्या|ఈ నెల|மாதம்|இந்த மாத|এই মাস/iu
const all = /\b(?:all time|overall|ever)\b|अब तक|आत्तापर्यंत|ఇప్పటివరకు|இதுவரை|এখন পর্যন্ত/iu

function findPeriod(input: string): VoicePeriod | undefined {
  if (week.test(input)) return 'week'
  if (month.test(input)) return 'month'
  if (todayWords.test(input)) return 'today'
  if (all.test(input)) return 'all'
}

const paid = String.raw`(?:received|(?:was\s+)?paid|got|gave|mila|mile|mil[eai]|payment received|मिल(?:ा|े|ी)|पाए|प्राप्त किए|मिळाले|दिल[ेा]|ఇచ్చారు|అందుకున్నాను|వచ్చాయి|వచ్చింది|கிடைத்தது|வந்தது|கொடுத்தார்|பெற்றேன்|পেয়েছি|পেয়েছি|পেলাম|দিয়েছে|দিয়েছে)`
const earned = String.raw`(?:earned|earnings?|(?:base|daily)\s+wage|wages?\s+(?:was|is)|salary|ka\s+kaam|का काम किया|कमाए|कमाया|कमाई|मजदूरी|मजुरी|रोजंदारी|సంపాదించాను|కూలి|சம்பாதித்தேன்|ஊதியம்|আয় করেছি|আয় করেছি|মজুরি)`
const work = /\b(?:worked|work record|record (?:my |today's )?work|log (?:my |today's )?work|kaam (?:kiya|kara)|shift (?:today|yesterday))\b|काम किया|काम दर्ज|काम केलं|काम केले|कामाची नोंद|काम नोंदवा|పని చేశాను|పని నమోదు|வேலை செய்தேன்|வேலையைப் பதிவு|কাজ করেছি|কাজ লিখ/iu
const payment = /\b(?:record (?:a |my )?payment|payment came|payment received)\b|भुगतान दर्ज|पेमेंट जमा|చెల్లింపు నమోదు|பணத்தைப் பதிவு|পেমেন্ট লিখে/iu
const query = /\b(?:how (?:much|many|long)|what(?:'s| is| are)|show|check|tell me|summary|total|report|print)\b|कितन|बताओ|दिखा|दाखव|किती|ఎంత|చూపించ|எவ்வளவு|எத்தனை|காட்டு|কত|দেখাও/iu
const overtime = /\b(?:over[ -]?time|extra hours?|ot)\b|ओवरटाइम|अतिरिक्त घंटे|जादा तास|అదనపు పని|ఓవర్‌టైమ్|கூடுதல் நேரம்|ওভারটাইম/iu
const reminder = /\b(?:remind(?:er)?|alert)\b|याद दिला|आठवण|గుర్తు చేయి|గుర్తుచేయి|நினைவூட்டு|মনে করিয়ে|মনে করিয়ে/iu
const profile = /\b(?:update (?:my )?profile|(?:change|set|update) (?:my )?(?:name|occupation|daily wage|standard hours|overtime rate))\b|प्रोफ़ाइल बदल|प्रोफाइल बदल|प्रोफाइल बदला|ప్రొఫైల్ మార్చు|சுயவிவரத்தை மாற்று|প্রোফাইল বদল/iu

function classify(input: string): IntentName {
  const choice = parseChoice(input)
  if (choice === true) return 'CONFIRM_ACTION'
  if (choice === false) return 'CANCEL_ACTION'
  if (selectLanguage(input) && (/^(?:english|hindi|telugu|tamil|marathi|bengali|bangla|हिन्दी|हिंदी|తెలుగు|தமிழ்|मराठी|বাংলা)[.!]?$/iu.test(input)
    || /\b(?:speak|switch|change language|language)\b|भाषा|में बोलो|मध्ये बोला|భాష|மொழி|ভাষা/iu.test(input))) return 'CHANGE_LANGUAGE'
  if (reminder.test(input)) return 'CREATE_REMINDER'
  if (/\b(?:delete|remove)\b|हटा|मिटा|काढून|తొలగించు|நீக்கு|মুছে/iu.test(input)) return 'DELETE_RECORD'
  if (profile.test(input)) return 'UPDATE_PROFILE'
  if (/\b(?:add|new) (?:a |an )?(?:employer|contractor)\b|ठेकेदार जोड़|कंत्राटदार जोडा|యజమానిని చేర్చు|முதலாளியைச் சேர்|নিয়োগকর্তা যোগ/iu.test(input)) return 'ADD_EMPLOYER'
  if (/\b(?:correct|edit|change)\b|सुधार|बदल|మార్చు|மாற்று|পরিবর্তন|সংশোধন/iu.test(input)) return 'EDIT_RECORD'
  if (query.test(input)) {
    if (/\b(?:pending|owe[sd]?|outstanding|unpaid|due|balance)\b|बकाया|बाकी|शिल्लक|బాకీ|రావాలి|நிலுவை|பாக்கி|বাকি|পাওনা/iu.test(input)) return 'CHECK_PENDING_WAGES'
    if (overtime.test(input)) return 'CHECK_OVERTIME'
    if (/\b(?:attendance|days (?:(?:have )?I )?worked|work ?days)\b|हाज़िरी|हाजिरी|उपस्थिती|హాజరు|வருகை|হাজিরা/iu.test(input)) return 'CHECK_ATTENDANCE'
    if (new RegExp(hourUnit, 'iu').test(input)) return 'CHECK_WORKING_HOURS'
    if (/\b(?:report|statement|export|csv|pdf)\b|रिपोर्ट|अहवाल|నివేదిక|அறிக்கை|রিপোর্ট/iu.test(input)) return 'GENERATE_REPORT'
    if (new RegExp(earned, 'iu').test(input) || /\b(?:income|made)\b|कमाए|कमाई|मिळकत|సంపాదన|வருமான|আয়|আয়/iu.test(input)) return 'CHECK_TOTAL_EARNINGS'
  }
  if (/\b(?:report|statement|export|csv|pdf)\b|रिपोर्ट|अहवाल|నివేదిక|அறிக்கை|রিপোর্ট/iu.test(input)) return 'GENERATE_REPORT'
  if (work.test(input) || new RegExp(earned, 'iu').test(input)) return 'RECORD_WORK'
  if (payment.test(input) || new RegExp(paid, 'iu').test(input)) return 'RECORD_PAYMENT'
  if (/\b(?:help|tutorial|how do i|how to)\b|मदद|मदत|సహాయం|உதவி|সাহায্য/iu.test(input)) return 'ASK_FOR_HELP'
  return 'UNKNOWN_INTENT'
}

const amountBridge = String.raw`(?:\s*(?:[:=]|\bonly\b|\bwas\b|\bis\b|\bthe\b|\bremaining\b|\bof\b|\bme\b|सिर्फ|केवल|फक्त|మాత్రమే|மட்டும்|শুধু))*\s*`

function amountsNear(input: string, marker: string, afterOnly = false) {
  const amounts = new Set<number>()
  const after = new RegExp(`${marker}${amountBridge}(?:${currency}\\s*)?(${amountToken})`, 'giu')
  const before = new RegExp(`(?<!\\d-|[:\\d-])(${amountToken})\\s*(?:${currency}\\s*)?${amountBridge}${marker}`, 'giu')
  for (const pattern of afterOnly ? [after] : [before, after]) {
    for (const match of input.matchAll(pattern)) {
      const paise = integerPaise(match[1])
      if (paise !== undefined) amounts.add(paise)
    }
  }
  return [...amounts]
}

function statedMoney(input: string) {
  const pattern = new RegExp(`${currency}\\s*(${amountToken})|(${amountToken})\\s*${currency}`, 'giu')
  return [...new Set([...input.matchAll(pattern)].map(match => integerPaise(match[1] ?? match[2])).filter(value => value !== undefined))]
}

function namedEmployer(input: string, employerCommand = false) {
  const name = employerCommand
    ? input.match(/\b(?:add|new) (?:a |an )?(?:employer|contractor)(?: (?:called|named))?\s+(.+)|(?:ठेकेदार जोड़ो|कंत्राटदार जोडा|యజమానిని చేర్చు|முதலாளியைச் சேர்|নিয়োগকর্তা যোগ)\s+(.+)/iu)
    : input.match(/\b(?:employer|contractor)\s*[:=]\s*([^.,;]+)|\b(?:employer|contractor)\s+(?:named|called)\s+([^.,;]+)|\bworked\s+for\s+([\p{L}\p{M}][-\p{L}\p{M} ]{0,100}?)(?=\s+(?:today|yesterday|on|and|for|from|where|at|but)\b|[,.;!?]|$)/iu)
  return (name?.[1] ?? name?.[2] ?? name?.[3])?.trim().replace(/[.!?।]+$/u, '').slice(0, 120) || undefined
}

function durations(input: string) {
  const pattern = new RegExp(`(${amountToken})\\s*(regular\\s+|overtime\\s+|extra\\s+)?${hourUnit}`, 'giu')
  const separator = /[,.]|\b(?:and|with|plus)\b|और|आणि|మరియు|மற்றும்|এবং/iu
  const matches = [...input.matchAll(pattern)]
  const items = matches.map((match, index) => {
    const next = matches[index + 1]
    const previous = matches[index - 1]
    const after = input.slice(match.index! + match[0].length, next?.index).split(separator)[0]
    const start = previous ? previous.index! + previous[0].length : 0
    const before = input.slice(start, match.index).split(separator).at(-1) ?? ''
    return { value: Number(match[1]), extra: overtime.test(after) || overtime.test(before.slice(-22)) || /overtime|extra/i.test(match[2] ?? '') }
  }).filter(item => item.value <= 24)
  const regular = items.filter(item => !item.extra)
  const extra = items.filter(item => item.extra)
  return {
    workingHours: regular.length === 1 ? regular[0].value : undefined,
    overtimeHours: extra.length === 1 ? extra[0].value : undefined,
  }
}

export function findField(input: string): VoiceField | undefined {
  if (/\bname\b|नाम|नाव|పేరు|பெயர்|নাম/iu.test(input)) return 'name'
  if (/\boccupation\b|पेशा|व्यवसाय|వృత్తి|தொழில்|পেশা/iu.test(input)) return 'occupation'
  if (overtime.test(input)) return 'overtime'
  if (new RegExp(hourUnit, 'iu').test(input)) return 'hours'
  if (/\bwage\b|मजदूरी|मजुरी|కూలి|கூலி|মজুরি/iu.test(input)) return 'wage'
}

function addIf<K extends keyof VoiceData>(data: VoiceData, key: K, value: VoiceData[K]) {
  if (value !== undefined) data[key] = value
}

export function parseIntent(text: string, locale: Locale, referenceTime = new Date(), confidence: number | null = null): VoiceIntent {
  const original = text.length <= 600 ? normalize(text) : ''
  const input = numericWords(original)
  const intent = classify(input)
  const data: VoiceData = {}
  const missing_fields: (keyof VoiceData)[] = []
  const alternatives = /\b(?:or|ya)\s+(?:₹\s*)?\d|(?:या|किंवा|లేదా|அல்லது|অথবা)\s*(?:₹\s*)?\d/iu
  const ambiguous = alternatives.test(input)
  const financialInput = input
    .replace(/\b(?:\d{4}-\d{2}-\d{2}|\d{1,2}[/.-]\d{1,2}[/.-]\d{4})\b/g, ' ')
    .replace(explicitTime, ' ')
  const unsupportedNegative = /(?:-\s*\d|\bminus\s+\d|\bnegative\s+\d)/iu.test(financialInput)
  const paidMarker = new RegExp(paid, 'iu')
  const earnedMarker = new RegExp(earned, 'iu')
  const unclearParts = financialInput.split(/[,;!?]|\.(?!\d)|\b(?:but|and)\b|लेकिन|और|मात्र|కానీ|ஆனால்|কিন্তু/iu)
    .filter(part => alternatives.test(part))
  const ambiguousReceipts = intent === 'RECORD_WORK' ? unclearParts.some(part => paidMarker.test(part)) : ambiguous
  const ambiguousBase = ambiguous && unclearParts.some(part => !paidMarker.test(part) || earnedMarker.test(part))
  const received = !ambiguousReceipts && !unsupportedNegative ? amountsNear(financialInput, paid) : []
  const stated = !ambiguous && !unsupportedNegative ? statedMoney(financialInput) : []
  if (['RECORD_WORK', 'RECORD_PAYMENT', 'EDIT_RECORD', 'DELETE_RECORD', 'CREATE_REMINDER'].includes(intent)) {
    addIf(data, 'date', extractDate(original, referenceTime, intent === 'CREATE_REMINDER'))
    addIf(data, 'employer', namedEmployer(original))
    const explicitDate = /\b(?:\d{4}-\d{2}-\d{2}|\d{1,2}[/.-]\d{1,2}[/.-]\d{4}|on (?:the )?\d{1,2}(?:st|nd|rd|th))\b/iu.test(original)
    if (explicitDate && !data.date) missing_fields.push('date')
  }
  switch (intent) {
    case 'RECORD_WORK': {
      const rate = !ambiguous && !unsupportedNegative ? amountsNear(financialInput, '(?:overtime rate|ot rate)') : []
      const overtimePay = !ambiguous && !unsupportedNegative ? amountsNear(financialInput, '(?:overtime pay|overtime earnings|ot pay)') : []
      const activeWage = !ambiguousBase && !unsupportedNegative ? amountsNear(financialInput.replace(/\bovertime earnings\b/giu, 'overtime amount'), earned) : []
      const possibleWage = stated.filter(amount => !received.includes(amount) && !rate.includes(amount) && !overtimePay.includes(amount))
      const base = activeWage.length ? activeWage : possibleWage
      const hours = unsupportedNegative ? undefined : durations(input)
      addIf(data, 'workingHours', hours?.workingHours)
      addIf(data, 'overtimeHours', hours?.overtimeHours)
      addIf(data, 'overtimeRatePaise', rate.length === 1 ? rate[0] : undefined)
      addIf(data, 'overtimeEarningsPaise', overtimePay.length === 1 ? overtimePay[0] : undefined)
      addIf(data, 'baseWagePaise', base.length === 1 ? base[0] : undefined)
      addIf(data, 'receivedPaise', received.length === 1 ? received[0] : undefined)
      if (overtime.test(input) && data.overtimeHours === undefined) missing_fields.push('overtimeHours')
      if (ambiguousBase || unsupportedNegative || base.length > 1) missing_fields.push('baseWagePaise')
      if (received.length > 1 || (paidMarker.test(input) && data.receivedPaise === undefined)) missing_fields.push('receivedPaise')
      break
    }
    case 'RECORD_PAYMENT': {
      const candidates = received.length ? received : stated
      if (candidates.length === 1 && candidates[0] > 0) data.amountPaise = candidates[0]
      if (!data.amountPaise) missing_fields.push('amountPaise')
      break
    }
    case 'EDIT_RECORD': {
      const changeTo = !ambiguous && !unsupportedNegative ? amountsNear(financialInput, '(?:\\bto\\b|से बदलकर|करके|కి|ஆக|করে)', true) : []
      const field = findField(input)
      addIf(data, 'field', field)
      if (field === 'hours' || field === 'overtime') {
        const after = input.split(/\bto\b/iu).at(-1) ?? ''
        const value = durations(after).workingHours ?? durations(after).overtimeHours ?? (changeTo.length === 1 ? changeTo[0] / 100 : undefined)
        if (field === 'hours') addIf(data, 'workingHours', value && value <= 24 ? value : undefined)
        else if (/\brate\b|दर|రేటు|விகிதம்|হার/iu.test(input)) {
          addIf(data, 'overtimeRatePaise', changeTo.length === 1 ? changeTo[0] : undefined)
        } else addIf(data, 'overtimeHours', value !== undefined && value <= 24 ? value : undefined)
      } else if (changeTo.length === 1) data.baseWagePaise = changeTo[0]
      if (!data.date && !missing_fields.includes('date')) missing_fields.push('date')
      if ((!field || field === 'wage') && data.baseWagePaise === undefined) missing_fields.push('baseWagePaise')
      break
    }
    case 'DELETE_RECORD':
      if (!data.date && !missing_fields.includes('date')) missing_fields.push('date')
      break
    case 'CREATE_REMINDER':
      addIf(data, 'time', extractTime(input))
      if (stated.length === 1) data.amountPaise = stated[0]
      addIf(data, 'text', original.match(/\b(?:to|about|of)\s+([^\n]{2,300})$|(?:विषय|विषयी|के बारे में|గురించి|பற்றி|সম্পর্কে)[:\s]+([^\n]{2,300})$/iu)?.slice(1).find(Boolean)?.trim())
      if (!data.date && !missing_fields.includes('date')) missing_fields.push('date')
      if (!data.time && /\b(?:at|by|around)\s+\d{1,2}\b/iu.test(input)) missing_fields.push('time')
      break
    case 'CHANGE_LANGUAGE':
      addIf(data, 'language', selectLanguage(original))
      break
    case 'UPDATE_PROFILE': {
      addIf(data, 'field', findField(input))
      const value = original.match(/(?:\bto\b|=|:|को|గా|ஆக|করে)\s*([^.!?]+)[.!?]?$/iu)?.[1]?.trim()
      addIf(data, 'text', value?.slice(0, 300))
      if (data.field === 'wage' || data.field === 'overtime') {
        const candidates = !ambiguous && !unsupportedNegative ? amountsNear(financialInput, '(?:\\bto\\b|=|:)', true) : []
        addIf(data, 'amountPaise', candidates.length === 1 ? candidates[0] : stated.length === 1 ? stated[0] : undefined)
      }
      if (data.field === 'hours') addIf(data, 'workingHours', durations(input).workingHours)
      break
    }
    case 'ADD_EMPLOYER':
      addIf(data, 'employer', namedEmployer(original, true))
      if (!data.employer) missing_fields.push('employer')
      break
    case 'CHECK_PENDING_WAGES':
    case 'CHECK_TOTAL_EARNINGS':
    case 'CHECK_ATTENDANCE':
    case 'CHECK_WORKING_HOURS':
    case 'CHECK_OVERTIME':
    case 'GENERATE_REPORT':
      addIf(data, 'period', findPeriod(input))
      break
  }
  return { intent, language: locale, data, missing_fields, requires_confirmation: confirmIntents.includes(intent), confidence }
}
