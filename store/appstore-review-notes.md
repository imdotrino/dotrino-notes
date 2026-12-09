# Notas para App Review — Dotrino Notes (iOS)

Texto del campo **Notes** de «App Review Information» en App Store Connect. Todavía no hay vídeo:
el repo no tiene `ReviewRecordingUITests`.

```
1. PURPOSE AND AUDIENCE
Dotrino Notes is a notepad for anyone. Notes are stored encrypted on the phone. If the user links the
phone to their own Dotrino vault, the notes also reach their other devices. Part of Dotrino,
open-source (MIT) apps built around the privacy of the user's data.

2. HOW TO ACCESS THE MAIN FEATURES
- First launch: "Create profile" makes a Dotrino profile on the phone (a key pair; no email, no
  password). "Adopt a profile" uses one the user already has.
- "New note": the first line is the title. Notes save on their own.
- "Search your notes" filters the list. "Pin to top" and "Delete" are in the note.
- Everything works offline and without a vault. "Sync" and the colored dot only matter when the
  phone is linked to a vault; "How to link this device to your vault" opens our help page
  (wiki.dotrino.com) in Safari.
- The button with two speech bubbles in the top bar opens "Share and feedback": our Discord, report
  a bug, share the app.

3. EXTERNAL SERVICES
- proxy.dotrino.com, our own open-source relay, only when the phone is linked to the user's own
  vault, to back up the notes. End-to-end encrypted: the relay cannot read it.
- profile.dotrino.com, vault.dotrino.com and id.dotrino.com: our own profile pages.
No third-party analytics, advertising, payment or AI services. No tracking.

4. PAYMENTS
None. No in-app purchases, no subscriptions, no donations, and no links to any. The app only opens
our own profile pages inside it, and they show no payment options inside the app.

5. PERMISSIONS
- Camera: to scan the pairing QR code of the user's vault.

6. REGIONAL DIFFERENCES
None. Same in every region, in Spanish and English.

7. REGULATED INDUSTRY / THIRD-PARTY MATERIAL
Not applicable. The app ships no content: notes are what the user writes. All code is our own (MIT).
```
