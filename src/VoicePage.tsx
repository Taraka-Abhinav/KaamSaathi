import { VoiceAssistant } from './voice'
import type { VoiceEdge } from './voice'
import type { Page } from './ui'
import type { Period } from './ledger'
import type { Locale } from './i18n'
import { resolveVoice } from './resolveVoice'

export default function VoicePage({ scope, edge, initialText, autoStart, ...page }: Page & {
  scope: string; edge?: VoiceEdge; initialText?: string; autoStart?: boolean;
  setLanguage: (locale: Locale) => Promise<void>; report: (period?: Period) => void
}) {
  return <VoiceAssistant locale={page.locale} scope={scope} edge={edge} playback={page.ledger.profile?.playback ?? false}
    initialText={initialText} autoStart={autoStart} resolve={(intent) => resolveVoice(intent, page)} />
}
