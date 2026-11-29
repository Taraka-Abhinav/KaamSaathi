const digitBlocks = [0x0966, 0x09e6, 0x0be6, 0x0c66, 0x0660, 0x06f0]

export function normalize(text: string) {
  return text.normalize('NFKC')
    .replace(/[‘’]/g, "'")
    .replace(/[।;]/g, '.')
    .replace(/[\u0966-\u096f\u09e6-\u09ef\u0be6-\u0bef\u0c66-\u0c6f\u0660-\u0669\u06f0-\u06f9]/g, digit => {
      const code = digit.codePointAt(0) ?? 0
      return String(code - (digitBlocks.find(start => code >= start && code < start + 10) ?? code))
    })
    .replace(/(?<=\d),(?=\d{2,3}(?:\D|$))/g, '')
    .trim()
}

const aliases = [
  'zero शून्य सिफर సున్నా பூஜ்ஜியம் শূন্য',
  'one एक ek ఒక ఒకటి ondu ஒன்று ஒரு oru একটা',
  'two दो do दोन don రెండు rendu இரண்டு இரு irandu দুই দু',
  'three तीन teen మూడు moodu மூன்று mundru তিন',
  'four चार chaar char నాలుగు nalugu நான்கு naangu চার',
  'five पाँच पांच paanch pach पाच ఐదు aidu ஐந்து aindhu পাঁচ',
  'six छह छः chhe सहा ఆరు aaru ஆறு ছয় ছয়',
  'seven सात saat ఏడు edu ஏழு ezhu সাত',
  'eight आठ aath ఎనిమిది enimidi எட்டு ettu আট',
  'nine नौ nau नऊ తొమ్మిది tommidi ஒன்பது onbadhu নয় নয়',
  'ten दस das दहा పది padi பத்து pathu দশ',
  'eleven ग्यारह gyarah अकरा పదకొండు பதினொன்று এগারো',
  'twelve बारह barah बारा పన్నెండు பன்னிரண்டு বারো',
  'thirteen तेरह तेरा పదమూడు பதின்மூன்று তেরো',
  'fourteen चौदह चौदा పద్నాలుగు பதினான்கு চৌদ্দ',
  'fifteen पंद्रह पंधरा పదిహేను பதினைந்து পনেরো',
  'sixteen सोलह सोळा పదహారు பதினாறு ষোলো',
  'seventeen सत्रह सतरा పదిహేడు பதினேழு সতেরো',
  'eighteen अठारह अठरा పద్దెనిమిది பதினெட்டு আঠারো',
  'nineteen उन्नीस एकोणीस పందొమ్మిది பத்தொன்பது উনিশ',
  'twenty बीस वीस ఇరవై இருபது বিশ',
]
const words = new Map(aliases.flatMap((row, value) => row.split(' ').map(word => [word, value] as const)))
for (const [value, row] of [
  [30, 'thirty तीस ముప్పై முப்பது ত্রিশ'],
  [40, 'forty चालीस चाळीस నలభై நாற்பது চল্লিশ'],
  [50, 'fifty पचास पन्नास యాభై ஐம்பது পঞ্চাশ'],
  [60, 'sixty साठ అరవై அறுபது ষাট'],
  [70, 'seventy सत्तर డెబ్బై எழுபது সত্তর'],
  [80, 'eighty अस्सी ऐंशी ఎనభై எண்பது আশি'],
  [90, 'ninety नब्बे नव्वद తొంభై தொண்ணூறு নব্বই'],
  [100, 'hundred सौ sau शंभर వంద vanda நூறு nooru একশ একশো শত'],
  [200, 'రెండువందలు இருநூறு দুশো'],
  [300, 'మూడువందలు முன்னூறு তিনশো'],
  [400, 'నాలుగువందలు நானூறு চারশো'],
  [500, 'ఐదువందలు ஐந்நூறு পাঁচশো'],
  [600, 'ఆరువందలు அறுநூறு ছয়শো'],
  [700, 'ఏడువందలు எழுநூறு সাতশো'],
  [800, 'ఎనిమిదివందలు எண்ணூறு আটশো'],
  [900, 'తొమ్మిదివందలు தொள்ளாயிரம் নয়শো'],
  [1000, 'thousand hazaar hazar हज़ार हजार వెయ్యి veyyi ஆயிரம் হাজার'],
  [100000, 'lakh lac लाख లక్ష லட்சம் লাখ লক্ষ'],
  [10000000, 'crore करोड़ कोटी కోటి கோடி কোটি'],
] as const) for (const word of row.split(' ')) words.set(word, value)

const letterToken = /[\p{L}\p{M}]+|\d+(?:\.\d+)?/gu
const canContinue = /^[\s-]+$/u

/** Parse common cardinal phrases while keeping the original spelling of names. */
export function numericWords(text: string) {
  const tokens = [...normalize(text).matchAll(letterToken)]
  const normalized = normalize(text)
  let result = ''
  let cursor = 0
  for (let index = 0; index < tokens.length; index++) {
    const start = tokens[index]
    const startValue = words.get(start[0].toLowerCase())
    const next = tokens[index + 1]
    const digitWithScale = /^\d+(?:\.\d+)?$/.test(start[0]) && next
      && canContinue.test(normalized.slice(start.index! + start[0].length, next.index))
      && (words.get(next[0].toLowerCase()) ?? 0) >= 100
    if (startValue === undefined && !digitWithScale) continue
    let group = startValue ?? Number(start[0])
    let total = 0
    let previous = group
    let end = start.index! + start[0].length
    while (index + 1 < tokens.length) {
      let following = tokens[index + 1]
      if (!canContinue.test(normalized.slice(end, following.index))) break
      let value = words.get(following[0].toLowerCase())
      let consumed = 1
      if (value === undefined && following[0].toLowerCase() === 'and' && previous >= 100 && tokens[index + 2]) {
        following = tokens[index + 2]
        value = words.get(following[0].toLowerCase())
        consumed = 2
      }
      if (value === undefined) break
      if (value >= 1000) {
        total += group * value
        group = 0
      } else if (value === 100 && group < 100) {
        group *= value
      } else if (value < 100 && (previous >= 100 || (previous >= 20 && previous % 10 === 0 && value < 10))) {
        group += value
      } else break
      previous = value
      index += consumed
      end = following.index! + following[0].length
    }
    result += normalized.slice(cursor, start.index) + (total + group)
    cursor = end
  }
  return result + normalized.slice(cursor)
}

export const amountToken = '(?<!\\d)(?<!\\d[.])\\d{1,8}(?:\\.\\d{1,2})?(?!\\d|[.]\\d)'
export const currency = '(?:₹|rs\\.?|rupees?|bucks|रुपये|रुपए|रुपया|रुपय(?:ां|े)?|रू(?:पये)?|रु\u200d?पये|रू\u200d?पया|रुपयांची|ரூபாய்|ரூ\.?|రూపాయలు|రూపాయి|రూ\\.?|টাকা|রুপি)'
export const hourUnit = '(?:hours?|hrs?\\.?|ghante|ghanta|taas|घंट(?:ा|े|ों)|तास|గంట(?:లు|ల)?|மணி(?:நேரம்)?|ঘণ্টা|ঘন্টা)'

export function integerPaise(value: string) {
  const [whole, fractional = ''] = value.split('.')
  const paise = Number(whole) * 100 + Number(fractional.padEnd(2, '0'))
  return Number.isSafeInteger(paise) && paise >= 0 && paise <= 1_000_000_000 ? paise : undefined
}

export function extractMoney(text: string): number | undefined {
  const normalized = numericWords(text)
  if (/(?:-\s*\d|\bminus\s+\d|\bnegative\s+\d)/i.test(normalized.replace(/\d{4}-\d{2}-\d{2}/g, ''))) return
  const matches = [...normalized.matchAll(new RegExp(amountToken, 'g'))]
  if (matches.length === 1) return integerPaise(matches[0][0])
}

export function extractHours(text: string): number | undefined {
  const normalized = numericWords(text)
  if (/^-\s*\d/.test(normalized)) return
  const found = normalized.match(new RegExp(`^(?:about )?(${amountToken})(?:\\s*${hourUnit})?[.!]?$|${amountToken}(?=\\s*${hourUnit})`, 'iu'))
  if (!found) return
  const hours = Number(found[1] ?? found[0])
  if (hours >= 0 && hours <= 24) return hours
}
