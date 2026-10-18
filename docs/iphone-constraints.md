# iPhone constraints (honest version)

These are hard Apple sandbox limits, not things to hack around.

1. **Screen sharing is view-only.** ReplayKit broadcast lets you *see* their
   screen; you can never *control* it. Starting a broadcast requires a
   long-press on the Screen Recording button in Control Center — the hardest
   step for a senior. Mitigation: practice once together on a call; in-app
   animated coach every time.
2. **No remote control, period.** So the model inverts: their phone is a camera
   + voice + big buttons; YOUR phone does the fixing (vault passwords,
   activation codes, OTPs they read aloud).
3. **No SMS/OTP auto-read.** iOS won't hand another app's SMS to you.
   Workaround: you're already on the call when the code arrives — they read it
   aloud, or you spot the banner in the screen share.
4. **No drawing on their screen** (unlike Android). Workaround: numbered step
   cards in their app that light up as they complete them, progress visible
   to you remotely.
5. **Camera-as-screen-share for TV:** no broadcast permission dance needed —
   just camera access. Best flow for TV logouts.

Net: iPhone MVP = panic button + call + camera share + step wizards on their
side; vault + rescue console on yours.
