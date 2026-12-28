// DrovVault General AI proxy (29 Dec 2026, Mohamed approved).
// The Gemini key lives ONLY in Supabase Edge Function Secrets
// (GEMINI_API_KEY). It is never sent to the browser, never logged,
// and never committed. Only a signed-in DrovVault user may call this,
// and only the general question text is forwarded — no Vault data.
const ALLOWED_ORIGINS = new Set([
  "https://drovgo.github.io",
  "http://localhost:8000",
  "http://127.0.0.1:8000",
]);

function cors(req: Request): HeadersInit {
  const origin = req.headers.get("origin") || "";
  return {
    "Access-Control-Allow-Origin": ALLOWED_ORIGINS.has(origin)
      ? origin
      : "https://drovgo.github.io",
    "Access-Control-Allow-Headers":
      "authorization, apikey, content-type, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Content-Type": "application/json",
  };
}

function json(req: Request, status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: cors(req) });
}

// Best-effort per-user rate limit (per warm instance). The Gemini free
// quota itself is the hard ceiling; the app falls back to local answers.
const hits = new Map<string, number[]>();
function rateLimited(userId: string): boolean {
  const now = Date.now();
  const day = (hits.get(userId) || []).filter((t) => now - t < 86_400_000);
  const minute = day.filter((t) => now - t < 60_000);
  if (minute.length >= 10 || day.length >= 100) return true;
  day.push(now);
  hits.set(userId, day);
  return false;
}

const SENSITIVE =
  /password|cvv|\botp\b|aadhaar number|card number|பாஸ்வேர்ட்|கடவுச்சொல்/i;

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(req) });
  if (req.method !== "POST") return json(req, 405, { error: "method" });

  const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") || "";
  const geminiKey = Deno.env.get("GEMINI_API_KEY") || "";
  if (!geminiKey) return json(req, 503, { error: "not-configured" });

  // Signed-in user only: verify the caller's Supabase access token.
  const auth = req.headers.get("authorization") || "";
  if (!auth.toLowerCase().startsWith("bearer ")) {
    return json(req, 401, { error: "no-session" });
  }
  const userRes = await fetch(`${supabaseUrl}/auth/v1/user`, {
    headers: { apikey: anonKey, Authorization: auth },
  });
  if (!userRes.ok) return json(req, 401, { error: "no-session" });
  const user = await userRes.json().catch(() => null);
  const userId = user && user.id ? String(user.id) : "";
  if (!userId) return json(req, 401, { error: "no-session" });
  if (rateLimited(userId)) return json(req, 429, { error: "rate-limit" });

  let payload: { question?: unknown; lang?: unknown } = {};
  try {
    payload = await req.json();
  } catch {
    return json(req, 400, { error: "bad-json" });
  }
  const question = String(payload.question || "").trim().slice(0, 1200);
  const lang = payload.lang === "en" ? "en" : "ta";
  if (!question) return json(req, 400, { error: "empty" });
  if (SENSITIVE.test(question) || /(?:\d[ -]?){12,}/.test(question)) {
    return json(req, 400, { error: "sensitive" });
  }

  const model = Deno.env.get("GEMINI_MODEL") || "gemini-3.5-flash-lite";
  const system = lang === "ta"
    ? "நீ DrovVault app-ன் General AI. தமிழ்ல, simple-ஆ, சுருக்கமா பதில் சொல்லு (simple English words mix பண்ணலாம்). Greeting எப்பவும் Hi மட்டும் தான் — வணக்கம் / Good morning சொல்லவே கூடாது. User-ன் Vault, password, card, Aadhaar data உனக்கு தெரியாது — அது பத்தி கேட்டா app-லயே பாக்க சொல்லு. தெரியாததை தெரியாதுன்னு சொல்லு."
    : "You are DrovVault's General AI. Answer simply and briefly in English. Greet with Hi only — never Vanakkam or Good morning. You have no access to the user's Vault, passwords, cards or Aadhaar — if asked about those, tell them to check inside the app. Admit what you do not know.";

  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": geminiKey,
      },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: "user", parts: [{ text: question }] }],
        generationConfig: { maxOutputTokens: 700, temperature: 0.6 },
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
  const answer = parts.map((p: { text?: string }) => p.text || "")
    .join("").trim().slice(0, 4000);
  if (!answer) return json(req, 502, { error: "empty-answer" });
  return json(req, 200, { answer });
});
