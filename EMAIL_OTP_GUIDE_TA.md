# DrovVault Email Sign-in Link — Guide (Mohamed)

## ஏன் OTP number வரல?
Supabase free email-ல **Sign in link** மட்டும் தான் வரும், OTP number வராது.
Email template மாத்தி number காட்டணும்னா custom SMTP setup வேணும்
(Supabase அப்படித்தான் வச்சிருக்கு). அதனால இப்ப **link தொடுற முறை** தான்
சரியான முறை — app அதுக்கு ready.

## சரியான flow
1. DrovVault-ல பேர் + mobile + email + 6 இலக்க PIN Password (ரெண்டு தடவை)
2. **Email link அனுப்புங்க** தொடுங்க
3. Email-ல **Sign in** link வரும் — அதை தொடுங்க
4. DrovVault தானா திறக்கும், "Email confirm ஆயிடுச்சு" வரும்
5. அதே 6 இலக்க PIN Password ஒரு தடவை போடுங்க → cloud save ON

## ஒரே முறை Supabase setting (ரெண்டும் வேணும்)
**Authentication → URL Configuration**
1. **Site URL:** `https://drovgo.github.io/DrovVault/` → Save changes
2. **Redirect URLs → Add URL:** அதே `https://drovgo.github.io/DrovVault/` → Save

Redirect URL add பண்ணலனா link தொட்டா `drovgo.github.io` 404 வரும்.
ரெண்டும் இருந்தா link நேரா DrovVault-க்கு வரும்.

## அப்புறம் test
Dummy item வச்சு uninstall → reinstall → அதே email + password →
எல்லாம் திரும்ப வரணும். அது pass ஆன பிறகு தான் real
Aadhaar / card photo.

Password chat-ல அனுப்பாதீங்க.
