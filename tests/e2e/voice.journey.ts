import { expect, test, type Page } from '@playwright/test'

async function mockSpeech(page: Page, utterances: string[]) {
  await page.addInitScript((messages) => {
    class TestSpeech extends EventTarget {
      onstart?: () => void
      onend?: () => void
      onresult?: (event: { results: unknown[] }) => void
      start() {
        queueMicrotask(() => {
          const transcript = messages.shift()
          if (!transcript) return
          this.onstart?.()
          this.onresult?.({ results: [Object.assign([{ transcript, confidence: 0.98 }], { isFinal: true })] })
          this.onend?.()
        })
      }
      stop() {}
      abort() {}
    }
    Object.defineProperty(window, 'SpeechRecognition', { value: TestSpeech, configurable: true })
  }, utterances)
}

test('spoken Telugu work is written only after an explicit yes', async ({ page }) => {
  await mockSpeech(page, ['ఈరోజు 700 రూపాయలు సంపాదించాను. 400 రూపాయలు ఇచ్చారు.', 'అవును, కానీ 800', 'అవును'])
  await page.goto('/')
  await page.getByRole('button', { name: 'తెలుగు', exact: true }).click()
  await page.reload()
  await page.getByRole('button', { name: 'డెమో చూడండి', exact: true }).click()
  await page.getByRole('navigation').getByRole('button', { name: 'మాట్లాడు', exact: true }).click()
  await page.getByRole('checkbox', { name: 'మాటలను గుర్తించడానికి అనుమతించండి', exact: true }).check()
  const microphone = page.getByRole('button', { name: 'రికార్డింగ్ మొదలుపెట్టండి', exact: true })
  const confirm = page.getByRole('button', { name: 'అవును, నిర్ధారించండి', exact: true })
  const saved = page.getByText(/పని రికార్డు సేవ్ అయింది\./u)

  await microphone.click()
  await expect(confirm).toBeVisible()
  await expect(page.getByRole('list', { name: 'వాయిస్ సహాయకుడు' })).toContainText('₹300')
  await expect(saved).toHaveCount(0)

  await microphone.click()
  await expect(page.getByText('నిర్ధారించడానికి అవును లేదా రద్దు చేయడానికి కాదు అని చెప్పండి.')).toBeVisible()
  await expect(saved).toHaveCount(0)

  await microphone.click()
  await expect(saved).toBeVisible()
  await expect(confirm).toHaveCount(0)
})

test('spoken language, wage and hours reach the guest profile review', async ({ page }) => {
  await mockSpeech(page, ['Telugu', 'రమేష్', '౭౦౦ రూపాయలు', 'ఏడు గంటలు'])
  await page.goto('/')
  await page.getByRole('checkbox', { name: 'Allow speech processing', exact: true }).check()
  await page.getByRole('button', { name: 'Tap to speak', exact: true }).click()
  await page.getByRole('button', { name: 'ఖాతా లేకుండా కొనసాగండి', exact: true }).click()

  const mic = page.getByRole('button', { name: 'మాట్లాడటానికి నొక్కండి', exact: true })
  const next = page.getByRole('button', { name: 'కొనసాగండి', exact: true })
  await mic.click()
  await expect(page.getByLabel('పేరు', { exact: true })).toHaveValue('రమేష్')
  await next.click()
  await next.click()
  await mic.click()
  await expect(page.getByLabel('రోజువారీ వేతనం (₹)', { exact: true })).toHaveValue('700')
  await next.click()
  await next.click()
  await mic.click()
  await expect(page.getByLabel('పని గంటలు', { exact: true })).toHaveValue('7')
  await next.click()
  await next.click()
  await expect(page.getByRole('heading', { name: 'మీ వివరాలు చూడండి', exact: true })).toBeVisible()
  await expect(page.getByText('₹700', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'నిర్ధారించి సేవ్ చేయండి', exact: true }).click()
  await expect(page.getByRole('heading', { name: /రమేష్/u })).toBeVisible()
})

test('voice settings preview and remember a different installed voice', async ({ page }) => {
  await page.addInitScript(() => {
    const voices = [
      { voiceURI: 'device-neerja', name: 'Neerja Natural', lang: 'en-IN', localService: true },
      { voiceURI: 'device-ravi', name: 'Ravi', lang: 'en-IN', localService: true },
      { voiceURI: 'remote-priya', name: 'Priya', lang: 'en-IN', localService: false },
      { voiceURI: 'device-french', name: 'French', lang: 'fr-FR', localService: true },
    ]
    const synthesis = Object.assign(new EventTarget(), {
      getVoices: () => voices,
      cancel() {},
      speak(utterance: { voice: { voiceURI: string }; onend?: () => void }) {
        document.documentElement.dataset.lastVoice = utterance.voice.voiceURI
        queueMicrotask(() => utterance.onend?.())
      },
    })
    Object.defineProperty(window, 'speechSynthesis', { value: synthesis })
    window.SpeechSynthesisUtterance = class {} as typeof SpeechSynthesisUtterance
  })
  await page.goto('/')
  await page.getByRole('button', { name: 'Try the demo', exact: true }).click()
  await page.getByRole('navigation').getByRole('button', { name: 'Profile', exact: true }).click()
  const voice = page.getByLabel('Assistant voice', { exact: true })
  const preview = page.getByRole('button', { name: 'Listen to sample', exact: true })
  const played = page.locator('html')
  await preview.click()
  await expect(played).toHaveAttribute('data-last-voice', 'device-neerja')
  await expect(voice.getByRole('option', { name: /Priya|French/u })).toHaveCount(0)
  await voice.selectOption('device:device-ravi')
  await preview.click()
  await expect(played).toHaveAttribute('data-last-voice', 'device-ravi')
  await page.reload()
  await expect(voice).toHaveValue('device:device-ravi')
  await page.getByRole('navigation').getByRole('button', { name: 'Voice', exact: true }).click()
  await page.getByRole('button', { name: 'Read aloud', exact: true }).click()
  await expect(played).toHaveAttribute('data-last-voice', 'device-ravi')
})
