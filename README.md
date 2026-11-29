# KaamSaathi

**Your Voice. Your Work. Your Rightful Earnings.**

KaamSaathi is a mobile-first wage book for Indian daily-wage workers. It records work, tracks what employers have paid, and keeps the balance visible. Use the microphone, dictate into the assistant's text field, or use the forms.

## Run the app

Run this from the repository root with Docker and Compose.

```sh
docker compose up --build
```

Open [http://localhost:8080](http://localhost:8080). Choose **Try the demo** for fictional records or **Set up my wage book** to start an empty one. The one-command build works without API keys.

For development, use Node.js 22 or later.

```sh
npm ci
npm run dev
```

Vite prints the local URL. To test the installable PWA and offline behavior, use the production preview.

```sh
npm run build
npm run preview
```

Open the preview online once and wait for its service worker to finish caching. Install it from a supported browser's menu. Production deployment requires HTTPS for the service worker and microphone.

## Try the wage workflow

1. Set up a guest wage book. Enter ₹700 as your normal daily wage and eight hours as your normal shift.
2. Open **Voice** and type or dictate “I worked eight hours today. I earned 700 rupees but received only 400.” Review the assistant's summary and confirm. Home shows ₹700 earned, ₹400 received, and ₹300 pending.
3. Say “I received a payment of 300 rupees” or open **Payments** and record ₹300. Confirm the allocation. Earnings stay at ₹700 and pending wages become ₹0.
4. Use **History** to edit or delete a work entry. Use **Reports** to download PDF or CSV, or share the PDF with a device share sheet when supported.

You can choose English, Hindi, Telugu, Tamil, Marathi, or Bengali. The built-in interpreter handles common wage commands in those languages. Speech recognition and spoken playback depend on the browser, installed language packs, or the optional cloud provider. The assistant always offers typed entry.

Open **Profile → Assistant voice** to listen to a sample and choose from the voices available for your language. The default favors a warm voice. The app remembers your choice on this device.

In Profile, open Assistant voice to hear a sample and select an available voice for your language. The selection stays on this device. When signed in with Sarvam configured and speech processing enabled, you can use the warm or deeper assistant voice. Installed voices work offline when the browser provides local speech.

### Dictate with Wispr Flow

With Flow running, tap **Voice**, focus **Type a message**, and dictate with your Flow shortcut or mobile keyboard. Review the inserted text, tap **Send**, and confirm any financial change in KaamSaathi. Flow can also enter a name, employer, or note into the corresponding form field. You can use the same workflow with your device's dictation keyboard. [Wispr Flow setup guide](https://docs.wisprflow.ai/articles/3152211871-setup-guide)

## How records work

- The frontend uses React, TypeScript, Vite, Tailwind, and Radix for confirmation dialogs. Charts use HTML and CSS with an accessible data list. Motion follows the device's reduced-motion setting.
- Guest, demo, and signed-in wage books use separate IndexedDB workspaces. Signing in opens that account's wage book. Export a guest copy in **Profile** before switching.
- Earnings and payments are separate. Received and pending figures for a work period describe payment allocations on work performed in that period. The payment history is filterable by receipt date in **Reports**. Unallocated advances appear separately in **Payments**.
- A payment applies to the selected record or to the employer's oldest outstanding records first. Confirmed work deletion preserves its receipts as unallocated advances.
- Local records and manual entry work offline after the first successful load. Signed-in changes queue for sync. If two devices make conflicting changes, KaamSaathi holds the local copy and offers export or confirmed replacement with the cloud copy.
- With signed-in cloud speech and consent, voice clips recorded offline stay in a local queue. Process them once online, review the transcript, and confirm a proposed financial action separately. Built-in reminders appear in the app. Device alerts require notification permission and an open app.
- Report PDFs render Indian-language text using browser font shaping. Use the CSV to copy or process report data programmatically. Reports are worker-maintained records.

## Deploy

Deploy `dist/` from `npm run build` to an HTTPS static host, or run the Docker image behind an HTTPS reverse proxy. Serve `index.html` and `sw.js` with revalidation and hashed assets with long-lived caching. The app uses hash navigation and can be hosted at an origin root.

Leave the public build variables in [.env.example](.env.example) empty for demo and guest mode. Follow [Supabase setup](docs/SUPABASE.md) to configure email or phone login, the private ledger migration, optional account sync, and Sarvam speech and structured extraction. Keep provider secrets in the Edge Function. Browser speech availability varies by device. Verify cloud login, microphone support, and spoken playback on pilot devices before rollout.

## Verify

```sh
npm test
npm run build
npx playwright install chromium
npm run test:e2e
```

Set `PLAYWRIGHT_BROWSER_CHANNEL=msedge` to use an installed Edge browser. The PostgreSQL integration and provider-mock commands are in [Supabase setup](docs/SUPABASE.md).
