import { locales, type Locale } from '../i18n'

const consentKey = (scope: string) => `kaamsaathi-voice-consent:${scope}`
const voiceKey = (scope: string, locale: Locale) => `kaamsaathi-voice-persona:${scope}:${locale}`

export function speechConsent(scope: string) {
  try { return localStorage.getItem(consentKey(scope)) === 'yes' } catch { return false }
}

export function saveSpeechConsent(scope: string, allowed: boolean) {
  try { localStorage.setItem(consentKey(scope), allowed ? 'yes' : 'no') } catch { /* optional */ }
}

export function preferredVoice(scope: string, locale: Locale) {
  try { return localStorage.getItem(voiceKey(scope, locale)) ?? 'warm' } catch { return 'warm' }
}

export function savePreferredVoice(scope: string, locale: Locale, voice: string) {
  try { localStorage.setItem(voiceKey(scope, locale), voice) } catch { /* optional */ }
}

export function clearSpeechPreferences(scope: string) {
  try {
    localStorage.removeItem(consentKey(scope))
    for (const { id } of locales) {
      localStorage.removeItem(voiceKey(scope, id))
    }
  } catch { /* optional */ }
}

export function voiceOptions(voices: SpeechSynthesisVoice[], locale: Locale, remoteAllowed: boolean) {
  const language = locale.slice(0, 2)
  const normalizedLocale = locale.toLowerCase()
  const score = (voice: SpeechSynthesisVoice) => {
    const name = voice.name
    // Browser voices expose a name and locale. Some engines identify their
    // neural or female voices by name and others expose only a language label.
    return (voice.lang.replace('_', '-').toLowerCase() === normalizedLocale ? 10 : 0)
      + (/\b(?:neerja|heera|swara|ananya|isha|pallavi|aarohi|nabanita|female|samantha)\b/i.test(name) ? 4 : 0)
      + (/\b(?:natural|neural|enhanced|premium)\b/i.test(name) ? 2 : 0)
      + (voice.localService ? 1 : 0)
  }
  return voices.filter(voice => voice.lang.replace('_', '-').toLowerCase().split('-')[0] === language
    && (voice.localService || remoteAllowed))
    .sort((a, b) => score(b) - score(a) || a.name.localeCompare(b.name))
}
