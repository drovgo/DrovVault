/* DrovVault encrypted sync — zero-knowledge client module.
   - Vault password never leaves the device.
   - Random DEK encrypts every item/file (AES-256-GCM).
   - DEK is wrapped by a PBKDF2(password) KEK (+ optional recovery phrase KEK).
   - Supabase stores ciphertext only; RLS keeps users apart.
   Works in browser (window.DrovVaultSync) and Node (module.exports) for tests. */
(function (global) {
  "use strict";
  const subtle = (global.crypto && global.crypto.subtle) ||
    (typeof require !== "undefined" ? require("crypto").webcrypto.subtle : null);
  const getRandom = n => {
    const a = new Uint8Array(n);
    (global.crypto || require("crypto").webcrypto).getRandomValues(a);
    return a;
  };
  const enc = new TextEncoder(), dec = new TextDecoder();
  const b64 = buf => {
    const bytes = new Uint8Array(buf); let s = "";
    bytes.forEach(b => s += String.fromCharCode(b));
    return (typeof btoa !== "undefined" ? btoa(s)
      : Buffer.from(bytes).toString("base64"));
  };
  const unb64 = s => {
    const bin = typeof atob !== "undefined" ? atob(s)
      : Buffer.from(s, "base64").toString("binary");
    const a = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i);
    return a;
  };
  const PBKDF2_ROUNDS = 600000;

  async function deriveKEK(secret, salt) {
    const base = await subtle.importKey("raw", enc.encode(secret),
      "PBKDF2", false, ["deriveKey"]);
    return subtle.deriveKey(
      { name: "PBKDF2", salt, iterations: PBKDF2_ROUNDS, hash: "SHA-256" },
      base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  }
  async function aesEncrypt(key, plaintextBytes) {
    const iv = getRandom(12);
    const ct = await subtle.encrypt({ name: "AES-GCM", iv }, key, plaintextBytes);
    const out = new Uint8Array(12 + ct.byteLength);
    out.set(iv); out.set(new Uint8Array(ct), 12);
    return b64(out);
  }
  async function aesDecrypt(key, packedB64) {
    const packed = unb64(packedB64);
    return subtle.decrypt({ name: "AES-GCM", iv: packed.slice(0, 12) },
      key, packed.slice(12));
  }

  /* --- vault key lifecycle --- */
  async function createVault(password, recoveryPhrase) {
    const dekRaw = getRandom(32);
    const salt = getRandom(16);
    const kek = await deriveKEK(password, salt);
    const wrapped = await aesEncrypt(kek, dekRaw);
    const out = { kdf_salt: b64(salt), wrapped_dek: wrapped,
      recovery_salt: null, wrapped_dek_recovery: null };
    if (recoveryPhrase) {
      const rsalt = getRandom(16);
      const rkek = await deriveKEK(recoveryPhrase, rsalt);
      out.recovery_salt = b64(rsalt);
      out.wrapped_dek_recovery = await aesEncrypt(rkek, dekRaw);
    }
    const dek = await subtle.importKey("raw", dekRaw,
      { name: "AES-GCM" }, true, ["encrypt", "decrypt"]);
    return { profile: out, dek };
  }
  async function unlockVault(password, profile) {
    const kek = await deriveKEK(password, unb64(profile.kdf_salt));
    const dekRaw = await aesDecrypt(kek, profile.wrapped_dek); // throws if wrong
    return subtle.importKey("raw", dekRaw,
      { name: "AES-GCM" }, true, ["encrypt", "decrypt"]);
  }
  async function unlockWithRecovery(phrase, profile) {
    const kek = await deriveKEK(phrase, unb64(profile.recovery_salt));
    const dekRaw = await aesDecrypt(kek, profile.wrapped_dek_recovery);
    return subtle.importKey("raw", dekRaw,
      { name: "AES-GCM" }, true, ["encrypt", "decrypt"]);
  }

  /* Local PIN wrap: lets the daily 6-digit PIN unlock the DEK on this
     device only. The wrapped blob never leaves the phone. */
  async function wrapDek(secret, dek) {
    const salt = getRandom(16);
    const kek = await deriveKEK(secret, salt);
    const raw = await subtle.exportKey("raw", dek);
    return { salt: b64(salt), wrapped: await aesEncrypt(kek, new Uint8Array(raw)) };
  }
  async function unwrapDek(secret, wrappedObj) {
    const kek = await deriveKEK(secret, unb64(wrappedObj.salt));
    const raw = await aesDecrypt(kek, wrappedObj.wrapped); // throws if wrong
    return subtle.importKey("raw", raw,
      { name: "AES-GCM" }, true, ["encrypt", "decrypt"]);
  }

  /* --- item / file encryption --- */
  const encryptItem = async (dek, itemObj) =>
    aesEncrypt(dek, enc.encode(JSON.stringify(itemObj)));
  const decryptItem = async (dek, ciphertext) =>
    JSON.parse(dec.decode(await aesDecrypt(dek, ciphertext)));
  const encryptBytes = (dek, bytes) => aesEncrypt(dek, bytes);
  const decryptBytes = async (dek, packed) =>
    new Uint8Array(await aesDecrypt(dek, packed));

  /* --- Supabase REST (no SDK dependency) --- */
  function client(cfg, accessToken) {
    const headers = { apikey: cfg.supabaseAnonKey,
      Authorization: "Bearer " + (accessToken || cfg.supabaseAnonKey),
      "Content-Type": "application/json" };
    const rest = cfg.supabaseUrl + "/rest/v1";
    async function req(method, path, body, extra) {
      const r = await fetch(rest + path, { method,
        headers: Object.assign({}, headers, extra || {}),
        body: body ? JSON.stringify(body) : undefined });
      const text = await r.text();
      if (!r.ok) throw new Error(method + " " + path + " -> " + r.status +
        (text ? " " + text.slice(0, 160) : ""));
      return text ? JSON.parse(text) : null;
    }
    return {
      /* OTP login: channel "email" (free) or "phone" (SMS provider needed).
         Supabase Auth REST: POST /auth/v1/otp then /auth/v1/verify. */
      async sendOtp(id, channel) {
        const redirectTo = cfg.emailRedirectTo ||
          (typeof location !== "undefined" ? location.origin + location.pathname : "");
        const body = channel === "phone"
          ? { phone: id, create_user: true }
          : { email: id, create_user: true,
              options: redirectTo ? { email_redirect_to: redirectTo } : undefined };
        const r = await fetch(cfg.supabaseUrl + "/auth/v1/otp",
          { method: "POST", headers, body: JSON.stringify(body) });
        if (!r.ok) throw new Error("sendOtp -> " + r.status + " " +
          (await r.text()).slice(0, 160));
      },
      async verifyOtp(id, token, channel) {
        /* First-time email uses the "Confirm signup" template; later
           logins use "Magic Link". Both must show {{ .Token }} as a
           6-digit number (see EMAIL_OTP_GUIDE_TA.md). Try the types
           in order so either template's number works. */
        const types = channel === "phone" ? ["sms"] : ["email", "signup", "magiclink"];
        let lastErr = "";
        for (const type of types) {
          const body = channel === "phone"
            ? { phone: id, token, type }
            : { email: id, token, type };
          const r = await fetch(cfg.supabaseUrl + "/auth/v1/verify",
            { method: "POST", headers, body: JSON.stringify(body) });
          if (r.ok) return r.json(); // { access_token, refresh_token, user }
          lastErr = "verifyOtp -> " + r.status + " " +
            (await r.text()).slice(0, 160);
        }
        throw new Error(lastErr);
      },
      async refreshSession(refreshToken) {
        const r = await fetch(cfg.supabaseUrl +
          "/auth/v1/token?grant_type=refresh_token",
          { method: "POST", headers,
            body: JSON.stringify({ refresh_token: refreshToken }) });
        if (!r.ok) throw new Error("refreshSession -> " + r.status);
        return r.json();
      },
      getProfile: userId =>
        req("GET", "/vault_profiles?user_id=eq." + userId + "&select=*")
          .then(rows => rows[0] || null),
      saveProfile: (userId, profile, displayName) =>
        req("POST", "/vault_profiles?on_conflict=user_id", Object.assign(
          { user_id: userId, display_name: displayName || null }, profile),
          { Prefer: "resolution=merge-duplicates" }),
      pushItems: rows => req("POST", "/vault_items?on_conflict=user_id,client_id", rows,
        { Prefer: "resolution=merge-duplicates" }),
      pullItems: (userId, sinceIso) => req("GET",
        "/vault_items?user_id=eq." + userId +
        (sinceIso ? "&updated_at=gt." + encodeURIComponent(sinceIso) : "") +
        "&select=client_id,ciphertext,version,deleted,updated_at" +
        "&order=updated_at.asc"),
      async uploadFile(userId, fileId, packedB64) {
        const r = await fetch(cfg.supabaseUrl + "/storage/v1/object/vault-files/" +
          userId + "/" + fileId + ".enc",
          { method: "POST", headers: Object.assign({}, headers,
              { "Content-Type": "text/plain", "x-upsert": "true" }),
            body: packedB64 });
        if (!r.ok) throw new Error("uploadFile -> " + r.status);
      },
      async downloadFile(userId, fileId) {
        const r = await fetch(cfg.supabaseUrl + "/storage/v1/object/vault-files/" +
          userId + "/" + fileId + ".enc", { headers });
        if (!r.ok) throw new Error("downloadFile -> " + r.status);
        return r.text();
      },
      deleteAll: userId => Promise.all([
        req("DELETE", "/vault_items?user_id=eq." + userId),
        req("DELETE", "/vault_profiles?user_id=eq." + userId)])
    };
  }

  const api = { createVault, unlockVault, unlockWithRecovery, wrapDek, unwrapDek,
    encryptItem, decryptItem, encryptBytes, decryptBytes, client };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  global.DrovVaultSync = api;
})(typeof window !== "undefined" ? window : globalThis);
