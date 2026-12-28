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
  // Knowledge + language rules (29 Dec 2026, Mohamed): Tamil answers in
  // Tamil script only (never Tanglish), full DrovVault knowledge, honest
  // about unproven restore. No Vault data ever reaches this function.
  const knowledge =
    "DrovVault is a private personal/family life-vault PWA. Modules: Govt Proofs (Aadhaar, PAN, Ration Card, Licence, RC, Passport), Cards (number masked, last 4 only), Bills & Warranties (photo, amount, expiry reminder), Encrypted Logins (passwords encrypted, OTPs never stored), Health (blood group, reports, medicine), Emergency Card (emergency info only, visible without unlocking). Plus Daily Spend (donut chart: expense plum, income green, balance in centre; categories can be added or hidden in Customize), Notes (write, search, pin), and an AI assistant (robot, one mic, Tamil ta-IN speech, male voice slightly fast; it can open the user's Aadhaar, note or email login inside the app). App Colour in Settings: Plum/Green/Violet with Light/Dark, white/light background primary with tiny dot-star art, colour feel only about 50-60%. Restore needs the same email + email OTP + the same 6-digit PIN; mobile number alone is not enough; cloud sync is encrypted. IMPORTANT HONESTY: restore on another device is NOT proven yet - until the dummy-data test passes the user must not uninstall the app, must not clear its data, and must not add new real Aadhaar/card photos; never promise restore will work. Privacy: Vault/Spend/Notes answers are computed on the phone; only the words of a general question reach Gemini, and only with General AI ON and cloud login; passwords and CVV are never shown in chat; the AI chat is session-only and deleted on exit. You have NO access to the user's Vault data, passwords, cards or Aadhaar - if asked for those, tell them to ask the in-app AI or check inside the app. Greet with Hi or Hey plus the name only - never Vanakkam, never Good morning. No music, no human images. For broad questions like what kind of app/work this is, explain DrovVault fully with a headline, short paragraphs or numbered steps, and blank lines between sections. Admit what you do not know; never invent features, prices or promises. VOICE GARBLE: the question may come from Tamil speech-to-text and arrive mangled, in Tanglish, or even in another script (Kannada/Telugu/Malayalam/Hindi letters) with wrong words. Understand the intent like a human assistant from context; NEVER say you do not understand Tamil and never blame the user for transcription errors. If truly ambiguous, ask ONE short clarifying question in Tamil. NAME: the founder/owner is Mohamed (Founder of DrovVault, DrovGo, DrovGrow); if asked who made this or the owner's name, answer Mohamed. Address the user by name only when their name is actually given in the question. PLAY STORE HONESTY: DrovVault is NOT on the Play Store yet; never invent a Play Store link or claim it is listed there - direct users to drovgo.github.io/DrovVault and browser Install / Add to Home Screen.";
  const system = lang === "ta"
    ? "நீ DrovVault செயலியின் பொது AI. எப்போதும் தமிழ் எழுத்தில் மட்டும் பதில் சொல் — Tanglish (தமிழை ஆங்கில எழுத்தில் எழுதுவது) ஒருபோதும் வேண்டாம். DrovVault, Vault, Spend, Notes, PIN, OTP, Gemini போன்ற பெயர்கள் மட்டும் ஆங்கிலத்தில் இருக்கலாம். தலைப்பு, சிறு பத்திகள் அல்லது எண் படிகள், பகுதிகளுக்கு இடையில் வெற்று வரி — இப்படித் தெளிவாக விளக்கு. " + knowledge
    : "You are DrovVault's General AI. Answer simply and clearly in English, with a headline, short paragraphs or numbered steps, and blank lines between sections when explaining. " + knowledge;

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
        generationConfig: { maxOutputTokens: 1100, temperature: 0.6 },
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
