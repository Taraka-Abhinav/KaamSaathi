import { useEffect, useId, useState } from 'react'
import { Square, Volume2 } from 'lucide-react'
import { locales } from '../i18n'
import type { Locale } from '../i18n'
import { voiceCopy } from '../i18n/voice'
import { ErrorText, useOnline } from '../ui'
import { speak, stopSpeech } from './speech'
import type { VoiceEdge } from './speech'
import { preferredVoice, savePreferredVoice, saveSpeechConsent, speechConsent, voiceOptions } from './voicePreference'

const words = {
  title: ['Assistant voice', 'सहायक की आवाज़', 'సహాయకుడి స్వరం', 'உதவியாளர் குரல்', 'सहाय्यकाचा आवाज', 'সহকারীর কণ্ঠ'],
  warm: ['Warm voice (recommended)', 'नरम आवाज़ (सुझाव)', 'మృదువైన స్వరం (సిఫార్సు)', 'மென்மையான குரல் (பரிந்துரை)', 'मृदू आवाज (शिफारस)', 'মৃদু কণ্ঠ (প্রস্তাবিত)'],
  deeper: ['Deeper voice', 'गहरी आवाज़', 'లోతైన స్వరం', 'ஆழமான குரல்', 'खोल आवाज', 'ভারী কণ্ঠ'],
  preview: ['Listen to sample', 'आवाज़ का नमूना सुनें', 'స్వర నమూనా వినండి', 'மாதிரிக் குரலைக் கேளுங்கள்', 'आवाजाचा नमुना ऐका', 'কণ্ঠের নমুনা শুনুন'],
  local: ['Voice choice is saved on this device.', 'आवाज़ का चुनाव इस डिवाइस पर सहेजा जाता है।', 'స్వర ఎంపిక ఈ పరికరంలో సేవ్ అవుతుంది.', 'குரல் தேர்வு இந்தச் சாதனத்தில் சேமிக்கப்படும்.', 'आवाजाची निवड या उपकरणावर जतन होते.', 'কণ্ঠের পছন্দ এই ডিভাইসে সেভ থাকে।'],
  fallback: ['Install a voice for this language on your device to hear replies here.', 'जवाब सुनने के लिए इस भाषा की आवाज़ अपने डिवाइस में जोड़ें।', 'జవాబులు వినడానికి ఈ భాషకు సరిపోయే స్వరాన్ని పరికరంలో ఇన్‌స్టాల్ చేయండి.', 'பதில்களைக் கேட்க இந்த மொழிக்கான குரலைச் சாதனத்தில் நிறுவுங்கள்.', 'उत्तरे ऐकण्यासाठी या भाषेचा आवाज उपकरणावर स्थापित करा.', 'উত্তর শুনতে এই ভাষার কণ্ঠ ডিভাইসে ইনস্টল করুন।'],
  switched: ['The assistant voice is unavailable. Playing a browser voice.', 'सहायक की आवाज़ उपलब्ध नहीं है। ब्राउज़र की आवाज़ चला रहे हैं।', 'సహాయకుడి స్వరం అందుబాటులో లేదు. బ్రౌజర్ స్వరాన్ని వినిపిస్తున్నాం.', 'உதவியாளர் குரல் கிடைக்கவில்லை. உலாவியின் குரலைப் பயன்படுத்துகிறோம்.', 'सहाय्यकाचा आवाज उपलब्ध नाही. ब्राउझरचा आवाज वापरत आहोत.', 'সহকারীর কণ্ঠ পাওয়া যাচ্ছে না। ব্রাউজারের কণ্ঠ বাজানো হচ্ছে।'],
  remote: ['Uses a speech service', 'स्पीच सेवा इस्तेमाल करती है', 'మాటల సేవను ఉపయోగిస్తుంది', 'பேச்சுச் சேவையைப் பயன்படுத்தும்', 'वाणी सेवा वापरते', 'স্পিচ পরিষেবা ব্যবহার করে'],
  sample: ['Hi, I’m KaamSaathi. I can help you record your work and keep track of the wages you’re owed.', 'नमस्ते, मैं कामसाथी हूँ। मैं आपका काम दर्ज करने और बकाया मज़दूरी का हिसाब रखने में मदद कर सकती हूँ।', 'నమస్కారం, నేను కామ్‌సాథి. మీ పనిని నమోదు చేయడానికీ, మీకు రావాల్సిన కూలి లెక్క పెట్టడానికీ సహాయం చేస్తాను.', 'வணக்கம், நான் காம்சாத்தி. உங்கள் வேலையைப் பதிவு செய்யவும் வரவேண்டிய கூலியைக் கண்காணிக்கவும் உதவுகிறேன்.', 'नमस्कार, मी कामसाथी. तुमच्या कामाची नोंद आणि बाकी मजुरीचा हिशोब ठेवायला मी मदत करू शकते.', 'নমস্কার, আমি কামসাথী। আপনার কাজ লিখে রাখতে আর কত মজুরি বাকি আছে তার হিসাব রাখতে সাহায্য করি।'],
} as const

export function VoiceSettings({ scope, locale, edge }: { scope: string; locale: Locale; edge?: VoiceEdge }) {
  const uid = useId()
  const online = useOnline()
  const [allowRemote, setAllowRemote] = useState(() => speechConsent(scope))
  const [choice, setChoice] = useState(() => preferredVoice(scope, locale))
  const [installed, setInstalled] = useState<SpeechSynthesisVoice[]>([])
  const [previewing, setPreviewing] = useState(false)
  const [error, setError] = useState('')
  const [usingFallback, setUsingFallback] = useState(false)
  const copy = voiceCopy(locale)
  const label = (key: keyof typeof words) => words[key][locales.findIndex(item => item.id === locale)]
  const cloudPlayback = !!edge && online && allowRemote
  const options = voiceOptions(installed, locale, online && allowRemote)
  const unavailable = !cloudPlayback && !options.length
  const visibleChoice = (choice === 'deeper' && cloudPlayback || options.some(voice => `device:${voice.voiceURI}` === choice)) ? choice : 'warm'

  useEffect(() => {
    const synthesis = window.speechSynthesis
    if (!synthesis) return
    const update = () => setInstalled(synthesis.getVoices())
    update()
    synthesis.addEventListener('voiceschanged', update)
    return () => synthesis.removeEventListener('voiceschanged', update)
  }, [])
  useEffect(() => () => stopSpeech(), [])

  return <div className="entry-form">
    <div className="field">
      <label htmlFor={`${uid}-choice`}>{label('title')}</label>
      <select id={`${uid}-choice`} value={visibleChoice} aria-describedby={`${uid}-voice`} onChange={event => {
        stopSpeech(); setPreviewing(false); setError(''); setUsingFallback(false)
        setChoice(event.target.value); savePreferredVoice(scope, locale, event.target.value)
      }}>
        <option value="warm">{label('warm')}</option>
        {cloudPlayback && <option value="deeper">{label('deeper')}</option>}
        {options.map(voice => <option value={`device:${voice.voiceURI}`} key={voice.voiceURI}>
          {voice.name}{voice.localService ? '' : ` · ${label('remote')}`}
        </option>)}
      </select>
    </div>
    <div className="actions align-end">
      <button type="button" className="btn secondary" disabled={unavailable} onClick={() => {
        if (previewing) { stopSpeech(); setPreviewing(false); return }
        setError(''); setUsingFallback(false)
        setPreviewing(true)
        speak(label('sample'), locale, {
          edge, consent: allowRemote, voice: choice, onEnd: () => setPreviewing(false),
          onError: () => setError(copy.playbackUnavailable), onFallback: () => setUsingFallback(true),
        })
      }}>{previewing ? <Square size={18} aria-hidden="true" /> : <Volume2 size={18} aria-hidden="true" />}
        {previewing ? copy.stopSpeech : label('preview')}
      </button>
    </div>
    <p className="muted field-wide" id={`${uid}-voice`}>{unavailable ? label('fallback') : label('local')}</p>
    <label className="check-field field-wide">
      <input type="checkbox" checked={allowRemote} aria-describedby={`${uid}-consent`} onChange={event => {
        stopSpeech(); setPreviewing(false); setError(''); setUsingFallback(false)
        setAllowRemote(event.target.checked); saveSpeechConsent(scope, event.target.checked)
      }} />
      {copy.consent}
    </label>
    <p className="muted field-wide" id={`${uid}-consent`}>{copy.consentHelp}</p>
    {usingFallback && <p className="muted field-wide" role="status">{label('switched')}</p>}
    <ErrorText>{error}</ErrorText>
  </div>
}

export function voiceSettingsTitle(locale: Locale) {
  return words.title[locales.findIndex(item => item.id === locale)]
}
