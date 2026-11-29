import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { Bell, BookOpen, CircleHelp, FileBarChart2, House, Mic, UserRound, WalletCards } from 'lucide-react'
import type { Session } from '@supabase/supabase-js'
import { Brand, Empty, Language, useOnline, views } from './ui'
import type { Page, View } from './ui'
import { isLocale } from './i18n'
import type { Locale } from './i18n'
import { demoLedger, id } from './ledger'
import type { Period, Profile, Work } from './ledger'
import { translator } from './strings'
import { cloud, cloudConfigured, invokeVoice } from './cloud'
import { seedDemo, useLedger } from './store'
import { ProfilePage, Welcome } from './Account'
import { Home } from './Home'
import { HistoryPage, PaymentPage, WorkPage } from './Records'
import type { VoiceEdge } from './voice'
import { clearVoiceQueue } from './voice'
import { clearSpeechPreferences } from './voice/voicePreference'

const Extras = {
  reports: lazy(() => import('./Extras').then(({ Reports }) => ({ default: Reports }))),
  reminders: lazy(() => import('./Extras').then(({ Reminders }) => ({ default: Reminders }))),
  help: lazy(() => import('./Extras').then(({ Help }) => ({ default: Help }))),
}
const Voice = lazy(() => import('./VoicePage'))
const nav = [
  { view: 'home', icon: House }, { view: 'history', icon: BookOpen }, { view: 'voice', icon: Mic },
  { view: 'payments', icon: WalletCards }, { view: 'profile', icon: UserRound },
] as const
const secondaryNav = [{ view: 'reports', icon: FileBarChart2 }, { view: 'reminders', icon: Bell }, { view: 'help', icon: CircleHelp }] as const
const route = (): View => {
  const hash = window.location.hash.slice(1) as View
  return views.includes(hash) ? hash : 'home'
}
const initialLocale = (): Locale => {
  const cached = localStorage.getItem('kaamsaathi:language')
  return isLocale(cached) ? cached : 'en-IN'
}

export default function App() {
  const [session, setSession] = useState<Session | null>()
  const [demo, setDemo] = useState(() => localStorage.getItem('kaamsaathi:demo') === 'true')
  const [language, languageState] = useState<Locale>(initialLocale)
  const [stage, setStage] = useState<'language' | 'access' | 'profile'>('language')
  const [view, setView] = useState<View>(route)
  const [editing, setEditing] = useState<{ row: Work; scope: string }>()
  const [returnView, setReturnView] = useState<View>('home')
  const [reportPeriod, setReportPeriod] = useState<Period>('month')
  const [requestedVoice, setVoice] = useState<{ text?: string; listen?: boolean; launch: number; scope: string }>()
  const [notice, setNotice] = useState('')
  const [booted, setBooted] = useState(false)
  const online = useOnline()
  const userId = session?.user.id
  const scope = demo ? 'demo' : userId ? `account:${userId}` : 'guest'
  const work = editing?.scope === scope ? editing.row : undefined
  const voice = requestedVoice?.scope === scope ? requestedVoice : undefined
  const store = useLedger(scope, online)
  const profile = store.ledger?.profile
  const locale = profile?.language ?? language
  const t = translator(locale)
  const main = useRef<HTMLElement>(null)
  const notified = useRef(new Set<string>())

  const go = (next: View) => {
    if (next === 'work' && view !== 'work') { setReturnView(view); setEditing(undefined) }
    if (next !== view) window.location.hash = next
    setView(next)
  }
  const edit = (item: Work) => { setReturnView('history'); setEditing({ row: item, scope }); window.location.hash = 'work'; setView('work') }
  const launchVoice = (text?: string, listen?: boolean) => { setVoice({ text, listen, launch: Date.now(), scope }); go('voice') }
  const report = (period: Period = 'month') => { setReportPeriod(period); go('reports') }
  const setLanguage = async (next: Locale) => {
    if (profile) await store.mutate((current) => ({ ...current, profile: { ...current.profile!, language: next } }))
    localStorage.setItem('kaamsaathi:language', next)
    languageState(next)
  }
  const choose = (next: Locale) => void setLanguage(next).catch(() => setNotice(t('failed')))
  const launchDemo = async () => {
    await seedDemo(demoLedger(locale))
    localStorage.setItem('kaamsaathi:demo', 'true')
    setDemo(true)
    go('home')
  }
  const exitDemo = () => {
    localStorage.removeItem('kaamsaathi:demo')
    setDemo(false)
    setStage(userId ? 'profile' : 'language')
    go('home')
  }
  const signOut = async () => {
    const result = await (await cloud()).auth.signOut({ scope: 'local' })
    if (result.error) throw result.error
    setStage('language'); go('home')
  }
  const clear = async () => {
    if (userId && !demo) await signOut()
    await clearVoiceQueue(scope)
    clearSpeechPreferences(scope)
    await store.clear()
    if (demo) exitDemo()
    else { setStage('language'); go('home') }
  }
  const remove = async () => {
    if (!userId) throw new Error('cloudUnavailable')
    const client = await cloud()
    const result = await client.rpc('delete_my_account', { p_user_id: userId })
    if (result.error) throw result.error
    await client.auth.signOut({ scope: 'local' })
    setSession(null)
    await clearVoiceQueue(scope)
    clearSpeechPreferences(scope)
    await store.clear()
    setStage('language')
    go('home')
  }
  const save = async (newProfile: Profile, employer: string) => {
    await store.mutate((current) => {
      const existing = current.employers.find((item) => item.name.toLocaleLowerCase() === employer.toLocaleLowerCase())
      const employerId = existing?.id ?? (employer ? id() : null)
      return { ...current, profile: { ...newProfile, employerId }, employers: !existing && employerId ? [...current.employers, { id: employerId, name: employer }] : current.employers }
    })
    go('home')
  }
  const edge: VoiceEdge | undefined = userId && !demo ? (body) => invokeVoice(userId, body) : undefined

  useEffect(() => {
    if (!cloudConfigured) { setSession(null); return }
    let active = true
    let unsubscribe: (() => void) | undefined
    void cloud().then((client) => {
      if (!active) return
      const { data: { subscription } } = client.auth.onAuthStateChange((_event, next) => {
        if (active) setSession(next)
      })
      unsubscribe = () => subscription.unsubscribe()
    }).catch(() => { if (active) setSession(null) })
    return () => { active = false; unsubscribe?.() }
  }, [])
  useEffect(() => {
    const boot = window.setTimeout(() => setBooted(true), window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 380)
    return () => window.clearTimeout(boot)
  }, [])
  useEffect(() => { document.documentElement.lang = locale }, [locale])
  useEffect(() => { setEditing(undefined); setVoice(undefined); setNotice('') }, [scope])
  useEffect(() => {
    const navigate = () => setView(route())
    window.addEventListener('hashchange', navigate)
    return () => window.removeEventListener('hashchange', navigate)
  }, [])
  useEffect(() => {
    window.scrollTo(0, 0)
    main.current?.focus({ preventScroll: true })
    if (view !== 'voice') setVoice(undefined)
  }, [view])
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(''), 5500)
    return () => clearTimeout(timer)
  }, [notice])
  useEffect(() => {
    if (!profile?.notifications || !('Notification' in window) || Notification.permission !== 'granted') return
    const reminders = store.ledger?.reminders ?? []
    const check = () => {
      for (const reminder of reminders) {
        if (reminder.completed || Date.parse(reminder.datetime) > Date.now() || notified.current.has(reminder.id)) continue
        notified.current.add(reminder.id)
        const options = { body: reminder.title, tag: reminder.id, icon: '/icon-192.png' }
        void navigator.serviceWorker?.getRegistration().then((registration) => {
          if (registration) return registration.showNotification(translator(locale)('due'), options)
          new Notification(translator(locale)('due'), options)
        }).catch(() => undefined)
      }
    }
    check()
    const handle = setInterval(check, 30_000)
    return () => clearInterval(handle)
  }, [store.ledger?.reminders, profile?.notifications, locale])

  if (store.failed) return <main className="splash"><Brand /><p role="alert">{t('failed')}</p></main>
  if (!booted || !store.ledger || session === undefined || (userId && !demo && !profile && online && store.syncState === 'syncing')) {
    return <main className="splash"><Brand /><p>{t('tagline')}</p><p className="muted" role="status">{t('loading')}</p></main>
  }
  if (!profile) return <Welcome key={scope} {...{ t, locale, choose, save }} signedIn={!!userId} demo={launchDemo}
    stage={userId ? 'profile' : stage} begin={() => setStage('access')} guest={() => setStage('profile')} reset={() => setStage('language')} />

  const page: Page = { t, locale, ledger: store.ledger, go, mutate: store.mutate, notify: setNotice }
  const due = store.ledger.reminders.filter((row) => !row.completed && Date.parse(row.datetime) <= Date.now()).length
  return <>
    <a className="skip-link" href="#main-content" onClick={(event) => { event.preventDefault(); main.current?.focus() }}>{t('skip')}</a>
    <aside className="sidebar">
      <button className="brand-button" onClick={() => go('home')}><Brand /></button>
      <nav className="desktop-nav" aria-label="KaamSaathi">
        {[...nav, ...secondaryNav].map(({ view: target, icon: Icon }) => <button key={target} aria-current={view === target ? 'page' : undefined} className={view === target ? 'selected' : ''} onClick={() => go(target)}><Icon size={21} aria-hidden="true" /><span>{t(target)}</span></button>)}
      </nav>
      <div className="sidebar-profile"><span className="avatar">{profile.name.trim().substring(0, 1).toLocaleUpperCase()}</span><div><strong>{profile.name}</strong><small>{t(demo ? 'demoMode' : userId ? 'profile' : 'local')}</small></div></div>
    </aside>
    <div className="workspace">
      <header className="topbar">
        <div className="topbar-brand"><Brand /></div><span className="topbar-page">{t(view === 'work' ? 'record' : view)}</span>
        <div className="topbar-options">
          <span className={`connectivity ${online ? 'online' : 'offline'}`} role="status"><i aria-hidden="true" />{t(online ? 'online' : 'offline')}</span>
          <Language label={t('language')} locale={locale} change={choose} />
          <button className="icon-btn bell-button" aria-label={t('reminders')} onClick={() => go('reminders')}><Bell size={20} aria-hidden="true" />{due > 0 && <i aria-hidden="true" />}</button>
        </div>
      </header>
      <main className="main" id="main-content" ref={main} tabIndex={-1} key={scope}>
        {demo && <div className="demo-banner"><div><strong>{t('demoMode')}</strong><span>{t('demoHint')}</span></div><button className="btn secondary" onClick={exitDemo}>{t('exitDemo')}</button></div>}
        {scope.startsWith('account:') && (store.syncState === 'conflict' || store.syncState === 'failed') && <div className="notice" role="status">{t(store.syncState === 'conflict' ? 'conflict' : 'syncFailed')} <button className="link-btn" onClick={() => go('profile')}>{t('profile')}</button></div>}
        <Suspense fallback={<p role="status">{t('loading')}</p>}>
          {view === 'home' && <Home {...page} startVoice={launchVoice} />}
          {view === 'history' && <HistoryPage {...page} edit={edit} />}
          {view === 'work' && <WorkPage key={work?.id ?? 'new'} {...page} row={work} close={() => { setEditing(undefined); go(returnView) }} />}
          {view === 'payments' && <PaymentPage {...page} />}
          {view === 'voice' && <Voice key={voice?.launch ?? 'voice'} {...page} {...{ edge, scope, report, setLanguage }} initialText={voice?.text} autoStart={voice?.listen} />}
          {view === 'profile' && <ProfilePage {...page} {...{ store, demo, remove, clear, scope, edge }} logout={signOut} signedIn={!!userId && !demo} launch={launchDemo} change={choose} />}
          {view === 'reports' && <Extras.reports {...page} key={reportPeriod} initial={reportPeriod} />}
          {view === 'reminders' && <Extras.reminders {...page} />}
          {view === 'help' && <Extras.help {...page} {...{ scope, edge }} />}
        </Suspense>
      </main>
    </div>
    <nav className="mobile-nav" aria-label="KaamSaathi">
      {nav.map(({ view: target, icon: Icon }) => <button key={target} aria-current={target === view ? 'page' : undefined} className={`nav-${target}`} onClick={() => go(target)}><span><Icon size={22} aria-hidden="true" /></span>{t(target)}</button>)}
    </nav>
    <div className={notice ? 'toast' : 'sr-only'} role="status">{notice}</div>
  </>
}
