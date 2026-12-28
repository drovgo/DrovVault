# DrovVault General AI (Gemini free) — setup

Mohamed approved 29 Dec 2026. General questions only; Vault data,
passwords, cards and Aadhaar never leave the phone. The app answers
Vault/Spend/Notes questions locally first and only sends a general
question here when the **General AI** toggle is ON. If this function
is missing, out of free quota, or errors, the app falls back to its
local answers.

## One-time setup (browser, secure — key never in chat/Git)

1. Google AI Studio (aistudio.google.com) → **Get API key** → create a
   free key in Mohamed's Google account. Do not paste it in chat.
2. Supabase dashboard → DrovVault project → **Edge Functions** →
   **Deploy a new function / Via Editor** → name it exactly
   `gemini-general`, paste `index.ts` from this folder, Deploy.
   Keep **Verify JWT ON** (the function also verifies the signed-in
   user itself).
3. Supabase → **Edge Functions → Secrets** (or Project Settings →
   Edge Functions) → add secret `GEMINI_API_KEY` = the AI Studio key.
   Optional: `GEMINI_MODEL` (default `gemini-3.5-flash-lite`).
4. Test in the app: AI tab → General AI ON → ask a general question
   in Tamil (e.g. "இந்தியாவின் தலைநகரம் எது?"). Then ask a Vault
   question and confirm it still answers locally. Turn the toggle OFF
   and confirm general questions stay on the phone.

## Safety rules in code

- Key only in Edge Function Secrets; read via `Deno.env.get`.
- Signed-in Supabase user required; per-user rate limit
  (10/minute, 100/day best-effort) plus Gemini free quota ceiling.
- Question capped at 1,200 chars; sensitive words / long digit runs
  refused on both phone and server; answer capped at 4,000 chars.
- CORS limited to https://drovgo.github.io (plus localhost for tests).
- Provider errors are never echoed back or logged with the key.
