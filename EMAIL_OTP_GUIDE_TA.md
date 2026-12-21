# DrovVault Email OTP Number — Guide (Mohamed)

## ஏன் link மட்டும் வந்தது?
Supabase default email-ல OTP number இல்ல, link மட்டும் தான் இருக்கும்.
Template-ல `{{ .Token }}` சேர்த்தா பெரிய 6 இலக்க number வரும்.
இது ஒரே முறை setting. அப்புறம் எல்லாருக்கும் number தான் வரும்.

## Step 1 — Confirm signup template
1. supabase.com → **DrovVault** project திறங்க
2. இடது menu → **Authentication**
3. **Email Templates** (சில screen-ல **Emails**)
4. **Confirm signup** தொடுங்க
5. Subject-ல போடுங்க: `DrovVault OTP: {{ .Token }}`
6. கீழ இருக்குற பெரிய box-ல இருக்குறதை எல்லாம் delete பண்ணிட்டு, இதை paste பண்ணுங்க:

```html
<h2>DrovVault OTP</h2>
<p>உங்க DrovVault OTP number:</p>
<p style="font-size:36px;font-weight:bold;letter-spacing:6px">{{ .Token }}</p>
<p>இந்த 6 இலக்க number-ஐ DrovVault app-ல போடுங்க. Link தொட வேண்டாம்.</p>
<p>Enter this 6-digit number in the DrovVault app. Do not tap any link.</p>
```

7. **Save** தொடுங்க

## Step 2 — Magic Link template (அதே மாதிரி)
1. அதே **Email Templates**-ல **Magic Link** தொடுங்க
2. Subject: `DrovVault OTP: {{ .Token }}`
3. Box-ல மேல இருக்குற அதே HTML paste பண்ணுங்க
4. **Save** தொடுங்க

> ரெண்டு template-ம் வேணும்: முதல் முறை Confirm signup வரும்,
> அடுத்த முறை Magic Link வரும். ரெண்டுலயும் number இருந்தா தான் சரி.

## Step 3 — localhost error சரி பண்ண (Site URL)
Link தொட்டா `localhost:3000` error வந்தது இதனால தான்.
1. **Authentication → URL Configuration**
2. **Site URL**-ல இருக்குறதை delete பண்ணிட்டு போடுங்க:
   `https://drovgo.github.io/DrovVault/`
3. **Save** தொடுங்க

## Step 4 — Test
1. DrovVault app close பண்ணி மறுபடி open பண்ணுங்க
2. Details போட்டு **OTP அனுப்புங்க** தொடுங்க
3. Email-ல பெரிய 6 இலக்க number வரும்
4. அந்த number-ஐ app-ல போட்டு **Confirm** தொடுங்க
5. Vault திறந்தா cloud save ON. அப்புறம் dummy item வச்சு
   uninstall → reinstall → restore test. அது pass ஆன பிறகு தான்
   real Aadhaar / card photo.

OTP-யும் password-ம் chat-ல அனுப்பாதீங்க.
