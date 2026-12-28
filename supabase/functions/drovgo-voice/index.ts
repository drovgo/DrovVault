// DrovGo voice transcription proxy (29 Dec 2026, Mohamed approved).
// iPhone Safari speech recognition is unreliable for Tamil, so the
// DrovGo AI records a short clip and sends it here; Gemini returns
// text only. The Gemini key lives ONLY in Supabase Edge Function
// Secrets (GEMINI_API_KEY, same secret as gemini-general). Audio is
// never stored, never logged, and only the transcript is returned.
// Deploy with JWT verification OFF (public customer app, no login);
// abuse is limited by origin check, size cap and per-IP rate limit.
const ALLOWED_ORIGINS = new Set([
  "https://drovgo.in",
  "https://www.drovgo.in",
  "https://drovgo.github.io",
  "http://localhost:8000",
  "http://127.0.0.1:8000",
]);

function cors(req: Request): HeadersInit {
  const origin = req.headers.get("origin") || "";
  return {
    "Access-Control-Allow-Origin": ALLOWED_ORIGINS.has(origin)
      ? origin
      : "https://drovgo.in",
    "Access-Control-Allow-Headers":
      "authorization, apikey, content-type, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Content-Type": "application/json",
  };
}

function json(req: Request, status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: cors(req) });
}

// Best-effort per-IP rate limit (per warm instance). The Gemini free
// quota itself is the hard ceiling; the app falls back to typing.
const hits = new Map<string, number[]>();
function rateLimited(ip: string): boolean {
  const now = Date.now();
  const day = (hits.get(ip) || []).filter((t) => now - t < 86_400_000);
  const minute = day.filter((t) => now - t < 60_000);
  if (minute.length >= 6 || day.length >= 60) return true;
  day.push(now);
  hits.set(ip, day);
  return false;
}

const ALLOWED_MIME = new Set([
  "audio/mp4",
  "audio/m4a",
  "audio/webm",
  "audio/ogg",
  "audio/wav",
  "audio/mpeg",
  "audio/aac",
  "audio/opus",
]);

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(req) });
  if (req.method !== "POST") return json(req, 405, { error: "method" });

  const origin = req.headers.get("origin") || "";
  if (!ALLOWED_ORIGINS.has(origin)) return json(req, 403, { error: "origin" });

  const geminiKey = Deno.env.get("GEMINI_API_KEY") || "";
  if (!geminiKey) return json(req, 503, { error: "not-configured" });

  const ip = (req.headers.get("x-forwarded-for") || "unknown")
    .split(",")[0].trim();
  if (rateLimited(ip)) return json(req, 429, { error: "rate-limit" });

  let payload: { audio?: unknown; mimeType?: unknown } = {};
  try {
    payload = await req.json();
  } catch {
    return json(req, 400, { error: "bad-json" });
  }
  const audio = String(payload.audio || "");
  const mimeType = String(payload.mimeType || "").split(";")[0].trim().toLowerCase();
  // ~1 MB of audio max (about 20 seconds); reject anything bigger.
  if (!audio || audio.length > 1_400_000) {
    return json(req, 400, { error: "audio-size" });
  }
  if (!ALLOWED_MIME.has(mimeType)) return json(req, 400, { error: "mime" });

  const model = Deno.env.get("GEMINI_VOICE_MODEL") ||
    Deno.env.get("GEMINI_MODEL") || "gemini-3.5-flash-lite";
  const prompt =
    "Transcribe this short voice clip exactly as spoken. The speaker " +
    "usually speaks Tamil, sometimes mixed with simple English words " +
    "(app, ride, food, offer, tracker, DrovGo). Write Tamil words in " +
    "Tamil script and English words in English. Return ONLY the " +
    "transcript text, no explanation, no quotes. If there is no clear " +
    "speech, return an empty response.";

  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": geminiKey,
      },
      body: JSON.stringify({
        contents: [{
          role: "user",
          parts: [
            { text: prompt },
            { inlineData: { mimeType, data: audio } },
          ],
        }],
        generationConfig: { maxOutputTokens: 300, temperature: 0 },
      }),
    },
  );
  if (!res.ok) {
    // Never echo provider errors (they can contain request details).
    return json(req, res.status === 429 ? 429 : 502, {
      error: res.status === 429 ? "rate-limit" : "provider",
    });
  }
  const data = await res.json().catch(() => null);
  const parts = data?.candidates?.[0]?.content?.parts || [];
  const text = parts.map((p: { text?: string }) => p.text || "")
    .join("").trim().slice(0, 1000);
  if (!text) return json(req, 502, { error: "empty-transcript" });
  return json(req, 200, { text });
});
