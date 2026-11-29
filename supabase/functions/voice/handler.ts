import { format, isDate, isObject, localeOf, systemPrompt, validateExtraction } from "./intent.ts";

const maxAudioBytes = 2 * 1024 * 1024;
const maxBodyBytes = Math.ceil(maxAudioBytes / 3) * 4 + 1024;
const mimeExtensions: Record<string, string> = {
  "audio/webm": "webm", "video/webm": "webm", "audio/mp4": "m4a", "video/mp4": "mp4",
  "audio/ogg": "ogg", "audio/mpeg": "mp3", "audio/wav": "wav", "audio/x-wav": "wav",
  "audio/aac": "aac",
};
const provider = "https://api.sarvam.ai";
const speakers = {
  "en-IN": { warm: "ishita", deeper: "ratan" },
  "hi-IN": { warm: "priya", deeper: "shubh" },
  "te-IN": { warm: "neha", deeper: "ratan" },
  "ta-IN": { warm: "ishita", deeper: "rohan" },
  "mr-IN": { warm: "priya", deeper: "ratan" },
  "bn-IN": { warm: "roopa", deeper: "rehan" },
} as const;
const dateInIndia = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit",
});

class RequestError extends Error {
  constructor(readonly status: number, readonly code: string) {
    super(code);
  }
}

type Dependencies = { fetch: typeof globalThis.fetch; env: (name: string) => string | undefined };

function projectPublicKey(env: Dependencies["env"]): string | undefined {
  try {
    const configured = env("SUPABASE_PUBLISHABLE_KEYS");
    const keys: unknown = configured ? JSON.parse(configured) : null;
    if (isObject(keys) && typeof keys.default === "string" && keys.default) return keys.default;
  } catch {
    // Local stacks can still expose the legacy key.
  }
  return env("SUPABASE_ANON_KEY");
}

async function boundedBody(request: Request): Promise<unknown> {
  if (Number(request.headers.get("content-length")) > maxBodyBytes) throw new RequestError(413, "request_too_large");
  const reader = request.body?.getReader();
  if (!reader) throw new RequestError(400, "invalid_json");
  const decoder = new TextDecoder();
  let length = 0;
  let body = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > maxBodyBytes) {
        await reader.cancel();
        throw new RequestError(413, "request_too_large");
      }
      body += decoder.decode(value, { stream: true });
    }
    return JSON.parse(body + decoder.decode());
  } catch (error) {
    if (error instanceof RequestError) throw error;
    throw new RequestError(400, "invalid_json");
  } finally {
    reader.releaseLock();
  }
}

function clipFrom(data: Record<string, unknown>): { file: Blob; extension: string } {
  if (typeof data.mimeType !== "string" || typeof data.audioBase64 !== "string" ||
    data.audioBase64.length === 0 || data.audioBase64.length > maxBodyBytes) {
    throw new RequestError(400, "invalid_audio");
  }
  const mimeType = data.mimeType.split(";", 1)[0].toLowerCase();
  const extension = Object.hasOwn(mimeExtensions, mimeType) ? mimeExtensions[mimeType] : undefined;
  if (!extension) throw new RequestError(415, "unsupported_audio_format");
  let bytes: Uint8Array<ArrayBuffer>;
  try {
    bytes = Uint8Array.from(atob(data.audioBase64), (character) => character.charCodeAt(0));
  } catch {
    throw new RequestError(400, "invalid_audio");
  }
  if (bytes.byteLength === 0 || bytes.byteLength > maxAudioBytes) throw new RequestError(400, "invalid_audio");
  return { file: new Blob([bytes], { type: mimeType }), extension };
}

export async function handleVoice(request: Request, { fetch, env }: Dependencies): Promise<Response> {
  const origin = request.headers.get("origin");
  const allowed = env("KAAMSAATHI_ALLOWED_ORIGINS")?.split(",").map((value) => value.trim()).filter(Boolean) ?? [];
  const headers = new Headers({
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  });
  const respond = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers });
  if (origin && allowed.length && !allowed.includes(origin)) return respond({ error: "origin_denied" }, 403);
  if (origin) headers.set("Access-Control-Allow-Origin", allowed.length ? origin : "*");
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (request.method !== "POST") return respond({ error: "method_not_allowed" }, 405);

  try {
    const authorization = request.headers.get("authorization");
    if (!authorization || !/^Bearer [^ ]+$/i.test(authorization)) throw new RequestError(401, "sign_in_required");
    const apiKey = env("SARVAM_API_KEY");
    const supabaseUrl = env("SUPABASE_URL");
    const publicKey = projectPublicKey(env);
    if (!apiKey || !supabaseUrl || !publicKey) throw new RequestError(503, "cloud_voice_unconfigured");

    const body = await boundedBody(request);
    if (!isObject(body) || typeof body.action !== "string" || !["transcribe", "speak", "extract"].includes(body.action)) {
      throw new RequestError(400, "invalid_action");
    }
    const language = localeOf(body.language);
    if (!language) throw new RequestError(400, "unsupported_language");
    if (body.consent !== true) throw new RequestError(403, "cloud_consent_required");
    const style = body.style ?? "warm";
    if (body.action === "speak" && style !== "warm" && style !== "deeper") throw new RequestError(400, "invalid_voice_style");
    const clip = body.action === "transcribe" ? clipFrom(body) : null;
    const text = typeof body.text === "string" ? body.text.trim() : "";
    if (!clip && (text.length === 0 || text.length > 1200)) throw new RequestError(400, "invalid_text");

    const authHeaders = { authorization, apikey: publicKey };
    const user = await fetch(`${supabaseUrl}/auth/v1/user`, {
      headers: authHeaders, signal: AbortSignal.timeout(5000),
    });
    if (user.status === 401 || user.status === 403) throw new RequestError(401, "sign_in_required");
    if (!user.ok) throw new RequestError(503, "sign_in_unavailable");

    const quota = await fetch(`${supabaseUrl}/rest/v1/rpc/kaamsaathi_consume_voice_quota`, {
      method: "POST", headers: { ...authHeaders, "Content-Type": "application/json" }, body: "{}",
      signal: AbortSignal.timeout(5000),
    });
    if (!quota.ok) throw new RequestError(503, "quota_unavailable");
    if (await quota.json() !== true) throw new RequestError(429, "voice_rate_limit");

    const providerHeaders = { "api-subscription-key": apiKey };
    const jsonHeaders = { ...providerHeaders, "Content-Type": "application/json" };
    const signal = AbortSignal.timeout(18000);
    if (clip) {
      const multipart = new FormData();
      multipart.set("file", clip.file, `voice.${clip.extension}`);
      multipart.set("model", "saaras:v4");
      multipart.set("mode", "codemix");
      multipart.set("language_code", language);
      const response = await fetch(`${provider}/speech-to-text`, {
        method: "POST", headers: providerHeaders, body: multipart, signal,
      });
      if (!response.ok) throw new RequestError(502, "speech_recognition_unavailable");
      const result: unknown = await response.json();
      if (!isObject(result) || typeof result.transcript !== "string" ||
        !result.transcript.trim() || result.transcript.length > 1200) {
        throw new RequestError(422, "speech_unclear");
      }
      // Language detection confidence is distinct from transcript confidence.
      return respond({ transcript: result.transcript.trim(), language: localeOf(result.language_code) ?? language, confidence: null });
    }

    if (body.action === "speak") {
      const speaker = speakers[language][style === "deeper" ? "deeper" : "warm"];
      const response = await fetch(`${provider}/text-to-speech`, {
        method: "POST", headers: jsonHeaders, signal,
        body: JSON.stringify({
          text, language_code: language, model: "bulbul:v3", speaker,
          output_audio_codec: "mp3", enable_preprocessing: true, pace: 0.94,
        }),
      });
      if (!response.ok) throw new RequestError(502, "speech_playback_unavailable");
      const result: unknown = await response.json();
      const audio = isObject(result) && Array.isArray(result.audios) ? result.audios[0] : null;
      if (typeof audio !== "string" || audio.length === 0) throw new RequestError(502, "invalid_provider_response");
      return respond({ audioBase64: audio, mimeType: "audio/mpeg" });
    }

    const referenceDate = isDate(body.referenceDate) ? body.referenceDate : dateInIndia.format(new Date());
    const classification = await fetch(`${provider}/v1/chat/completions`, {
      method: "POST", headers: jsonHeaders, signal,
      body: JSON.stringify({
        model: "sarvam-105b-conversations", max_tokens: 650, temperature: 0,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: JSON.stringify({ language, referenceDate, utterance: text }) },
        ],
        response_format: format,
      }),
    });
    if (!classification.ok) throw new RequestError(502, "intent_extraction_unavailable");
    const result = await classification.json();
    const content: unknown = result?.choices?.[0]?.message?.content;
    if (typeof content !== "string") throw new RequestError(502, "invalid_provider_response");
    try {
      return respond(validateExtraction(JSON.parse(content), language));
    } catch {
      throw new RequestError(502, "invalid_provider_response");
    }
  } catch (error) {
    if (error instanceof RequestError) return respond({ error: error.code }, error.status);
    return respond({ error: "cloud_voice_unavailable" }, 503);
  }
}
