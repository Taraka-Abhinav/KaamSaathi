import { handleVoice } from "./handler.ts";
import { format } from "./intent.ts";

const gateway = "https://worker.example";
const auth = "https://auth.example";
const sarvam = "https://api.sarvam.ai";
const keys: Record<string, string> = {
  SARVAM_API_KEY: "test-server-secret",
  SUPABASE_URL: auth,
  SUPABASE_ANON_KEY: "test-public-key",
  KAAMSAATHI_ALLOWED_ORIGINS: gateway,
};

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function post(body: unknown, token = "worker-token") {
  return new Request(`${auth}/functions/v1/voice`, {
    method: "POST",
    headers: { origin: gateway, authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

function testProvider(handler?: (url: string, init?: RequestInit) => Response, quota = true) {
  const calls: string[] = [];
  const deps = {
    env: (name: string) => keys[name],
    fetch: ((input: string, init?: RequestInit) => {
      calls.push(input);
      if (input === `${auth}/auth/v1/user`) {
        const headers = new Headers(init?.headers);
        const valid = headers.get("authorization") === "Bearer worker-token" &&
          headers.get("apikey") === "test-public-key";
        return Promise.resolve(valid ? Response.json({ id: "worker" }) : new Response(null, { status: 401 }));
      }
      if (input === `${auth}/rest/v1/rpc/kaamsaathi_consume_voice_quota`) {
        return Promise.resolve(Response.json(quota));
      }
      return Promise.resolve(handler ? handler(input, init) : new Response(null, { status: 500 }));
    }) as typeof fetch,
  };
  return { calls, deps };
}

Deno.test("cloud voice requires explicit consent and authenticated quota", async () => {
  const { calls, deps } = testProvider(undefined, false);
  const body = { action: "extract", text: "I received ₹300", language: "en-IN", consent: true };
  assert((await handleVoice(post({ ...body, consent: false }), deps)).status === 403, "Consent gate");
  assert(calls.length === 0, "Consent failure called a service");
  assert((await handleVoice(post(body, "bad-token"), deps)).status === 401, "Authentication gate");
  assert((await handleVoice(post(body), deps)).status === 429, "Quota gate");
  assert(!calls.some((url) => url.startsWith(sarvam)), "Unauthorised request reached speech provider");
});

Deno.test("uses the default Supabase publishable key on projects without a legacy anon key", async () => {
  const { deps } = testProvider(undefined, false);
  const modernKeys = {
    ...keys, SUPABASE_ANON_KEY: "", SUPABASE_PUBLISHABLE_KEYS: '{"default":"test-public-key"}',
  } as Record<string, string>;
  const result = await handleVoice(post({ action: "extract", text: "Pending wages", language: "en-IN", consent: true }), {
    ...deps,
    env: (name) => modernKeys[name],
  });
  assert(result.status === 429, "The configured publishable key should authenticate before reaching the quota gate");
});

Deno.test("transcription sends a code-mixed Telugu recording, without an invented confidence score", async () => {
  const { deps } = testProvider((url, init) => {
    assert(url === `${sarvam}/speech-to-text`, "Speech endpoint");
    assert(new Headers(init?.headers).get("api-subscription-key") === keys.SARVAM_API_KEY, "Provider credentials");
    assert(init?.body instanceof FormData, "Multipart audio");
    assert(init.body.get("file") instanceof File, "Missing audio file");
    assert(init.body.get("mode") === "codemix" && init.body.get("language_code") === "te-IN", "Mixed Telugu request");
    return Response.json({ transcript: "ఈరోజు ₹700 సంపాదించాను", language_code: "te-IN" });
  });
  const response = await handleVoice(post({
    action: "transcribe", language: "te-IN", consent: true, mimeType: "audio/webm;codecs=opus", audioBase64: "AAEC",
  }), deps);
  assert(response.ok, "Transcription failed");
  const body = await response.json();
  assert(body.transcript === "ఈరోజు ₹700 సంపాదించాను" && body.language === "te-IN" && body.confidence === null,
    "Transcription response");
});

Deno.test("synthesis returns MP3 audio using the requested language", async () => {
  const { deps } = testProvider((url, init) => {
    assert(url === `${sarvam}/text-to-speech` && typeof init?.body === "string", "Speech playback request");
    const payload = JSON.parse(init.body);
    assert(payload.language_code === "hi-IN" && payload.output_audio_codec === "mp3", "Codec and language");
    assert(payload.speaker === "priya" && payload.pace === 0.94, "Default Hindi voice");
    return Response.json({ audios: ["AAEC"] });
  });
  const response = await handleVoice(post({ action: "speak", language: "hi-IN", consent: true, text: "₹300 बाकी हैं" }), deps);
  assert(response.ok, "Synthesis failed");
  const body = await response.json();
  assert(body.mimeType === "audio/mpeg" && body.audioBase64 === "AAEC", "Synthesis response");
});

Deno.test("optional voice style is mapped to an approved native speaker", async () => {
  const { calls, deps } = testProvider((_url, init) => {
    const payload = JSON.parse(String(init?.body));
    assert(payload.language_code === "bn-IN" && payload.speaker === "rehan", "Deeper Bengali voice");
    return Response.json({ audios: ["AAEC"] });
  });
  const body = { action: "speak", language: "bn-IN", consent: true, text: "হ্যালো" };
  assert((await handleVoice(post({ ...body, style: "arbitrary-speaker" }), deps)).status === 400, "Only approved styles");
  assert(calls.length === 0, "Invalid style called a service");
  assert((await handleVoice(post({ ...body, style: "deeper" }), deps)).ok, "Synthesis failed");
});

Deno.test("intent extraction returns a validated proposal and rejects unsupported fields", async () => {
  const data = Object.fromEntries(format.json_schema.schema.properties.data.required.map((field) => [field, null]));
  const requestText = "Aaj 700 rupees ka kaam kiya, 400 mila";
  const request = { action: "extract", text: requestText, language: "hi-IN", referenceDate: "2026-11-29", consent: true };
  const mock = (field: Record<string, unknown>) => testProvider((url, init) => {
    assert(url === `${sarvam}/v1/chat/completions` && typeof init?.body === "string", "Extraction endpoint");
    const payload = JSON.parse(init.body);
    const utterance = JSON.parse(payload.messages[1].content);
    assert(utterance.utterance === requestText && utterance.referenceDate === request.referenceDate, "Dated utterance");
    assert(payload.response_format.json_schema.strict && !payload.tools, "Model keeps a narrow role");
    return Response.json({
      choices: [{ message: { content: JSON.stringify({
        intent: "RECORD_WORK", missing_fields: ["workingHours"],
        data: { ...data, date: request.referenceDate, baseWagePaise: 70000, receivedPaise: 40000, ...field },
      }) } }],
    });
  });

  const accepted = await handleVoice(post(request), mock({}).deps);
  const proposal = await accepted.json();
  assert(accepted.ok && proposal.requires_confirmation && proposal.data.baseWagePaise === 70000, "Valid proposal");
  assert(proposal.confidence === null && proposal.missing_fields[0] === "workingHours", "Clarification signal");
  assert((await handleVoice(post(request), mock({ baseWagePaise: 70000.5 }).deps)).status === 502, "Fractional paise");
  assert((await handleVoice(post(request), mock({ arbitraryCommand: "delete all" }).deps)).status === 502, "Extra model field");
  assert((await handleVoice(post(request), mock({ date: "2026-02-30" }).deps)).status === 502, "Invalid model date");
});
