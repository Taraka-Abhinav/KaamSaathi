# Supabase and cloud voice

KaamSaathi runs in guest and fictional demo modes without a Supabase project. A configured Supabase project enables sign-in, private ledger sync and cloud account deletion. Cloud voice uses Sarvam AI and requires a signed-in session and voice-processing consent.

## Deploy the database and Edge Function

1. Create a Supabase project and install the Supabase CLI. From the repository root, authenticate the CLI, link your project and apply the migration.

   ```sh
   supabase login
   supabase link --project-ref YOUR_PROJECT_REF
   supabase db push
   ```

2. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` in the frontend build environment using the Supabase project URL and a public client key. Restrict the project Auth site URL and redirect allowlist to the app's HTTPS origin and explicitly needed development origins. [Supabase redirect URL guide](https://supabase.com/docs/guides/auth/redirect-urls)
3. Enable email sign-in in the Supabase Auth settings. The default email template delivers a sign-in link. To send a six-digit code instead, use the template's `{{ .Token }}` variable. For phone OTP, enable the phone provider and configure an SMS delivery provider in Supabase. Enter phone numbers in international format, such as `+91` followed by the mobile number. [Supabase email template guide](https://supabase.com/docs/guides/auth/auth-email-templates)
4. To enable cloud voice, set `SARVAM_API_KEY` as an Edge Function secret. For a deployed frontend, set `KAAMSAATHI_ALLOWED_ORIGINS` to its exact origin, with other permitted origins separated by commas. Deploy the function.

   ```sh
   supabase secrets set --env-file supabase/.env.local
   supabase functions deploy voice
   ```

   Copy [the Edge secret template](../supabase/.env.example) and fill it in locally. The platform supplies `SUPABASE_URL` and the default key in `SUPABASE_PUBLISHABLE_KEYS`. The function also accepts the legacy `SUPABASE_ANON_KEY` used by older local stacks. Keep secret and service-role keys in server environments. [Supabase Edge Function environment variables](https://supabase.com/docs/guides/functions/secrets)

## Ledger semantics

- `kaamsaathi_get_snapshot(p_user_id)` returns the caller's ledger and version. A fresh user has version zero. The ledger and account deletion RPCs verify the expected account against the authenticated session to protect requests initiated during an account change.
- `kaamsaathi_put_snapshot(p_user_id, p_expected_version, p_operation_id, p_data)` accepts a versioned ledger from the caller. A write validates the schema, checks the allocation and employer rules, then commits the normalized records and snapshot together. Reusing a successful operation ID with the same payload acknowledges the original version. Reusing it with a different payload raises an error.
- An outdated version returns the current remote version and ledger so the app can keep the local change and surface a conflict. The RPC serializes concurrent writes per account.
- Payment amounts stay in the payment history when a confirmed work deletion releases allocations. Their unallocated balance remains available as an advance.
- `delete_my_account(p_user_id)` deletes the authenticated account and its ledger, audit history, and sync metadata. Sign-out after deletion clears the caller's remaining client session.
- Authenticated users can select only their own normalized rows through Row Level Security. The sync RPC owns all client-initiated writes. Foreign keys keep allocations and employer links within an account. PostgreSQL computes overtime and earnings using integer paise and decimal hours.

## Cloud voice

The function verifies the Supabase session, requires explicit consent and applies a per-user limit of 20 calls per minute and 150 per Kolkata calendar day. The app can continue with supported browser voice or text when the cloud service is unavailable.

- Sarvam [Saaras v4 speech recognition](https://docs.sarvam.ai/api-reference/speech-to-text/transcribe) receives code-mixed audio clips under 30 seconds. KaamSaathi accepts clips up to 2 MiB.
- [Bulbul v3 synthesis](https://docs.sarvam.ai/api-reference/text-to-speech/convert) returns MP3 speech in the selected language.
- [Sarvam chat extraction](https://docs.sarvam.ai/api/token-factory/chat-completions) receives an utterance, language and reference date. The Edge Function checks the structured proposal before returning it to the app. The model has no ledger access. The app asks for confirmation before saving financial changes.

KaamSaathi's Edge Function handles audio and utterances in request memory. The provider receives the data required for the selected action. Review Sarvam's processing and retention terms for the deployed project before permitting cloud voice for workers.

## Test against a running project

Run the database integration test against a disposable local or staging project as its database owner. The test creates two accounts inside a transaction and rolls them back.

```sh
psql "$TEST_DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/ledger.sql
deno check supabase/functions/voice/index.ts
deno test supabase/functions/voice/handler_test.ts
```

Test a real sign-in and Sarvam call on each target browser after supplying credentials. The Deno tests mock external services and cover the request contract, consent, login, quota, multilingual output and malformed model responses.
