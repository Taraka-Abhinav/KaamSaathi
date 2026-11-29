export const locales = [
  { id: 'en-IN', short: 'en', name: 'English' },
  { id: 'hi-IN', short: 'hi', name: 'हिन्दी' },
  { id: 'te-IN', short: 'te', name: 'తెలుగు' },
  { id: 'ta-IN', short: 'ta', name: 'தமிழ்' },
  { id: 'mr-IN', short: 'mr', name: 'मराठी' },
  { id: 'bn-IN', short: 'bn', name: 'বাংলা' },
] as const

export type Locale = typeof locales[number]['id']
export type Language = typeof locales[number]['short']

export function isLocale(value: unknown): value is Locale {
  return locales.some(({ id }) => id === value)
}

export function localize<T>(locale: Locale, values: Record<Language, T>): T {
  return values[locales.find(({ id }) => id === locale)?.short ?? 'en']
}
