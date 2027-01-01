# 🃏 Ramy Tounsi

Tunisian Rami online with your friends. It's an installable PWA (Android and iPhone) with a real-time game server.

- **apps/web**: React + Vite PWA, deployed on **Vercel**
- **apps/server**: Node + Express + Socket.IO, deployed on **Render** (free tier)
- **packages/engine**: all the rules in pure TypeScript (shared by the server, the bots and the app's hints), with tests
- **Database**: **Neon** Postgres (users, sessions, profile pictures, rooms, game history). Tables are created automatically on startup, in their own `ramy` schema (not `public`); a database that still has them in `public` is moved over on the first start, data included.

Everything runs on free plans. No credit card needed.

## Features

- Sign in with a **6-digit code sent by email**. No passwords.
- **Use the same account on several phones**: sign in with your email again, or use a "Connect another phone" code generated on a phone that's already logged in.
- 2, 3 or 4 players, or **2 vs 2 teams**. Fill empty seats with bots ("Am Salah", "Khalti Fatma"…).
- Room settings: opening at 71 or 51 · opening run required (joker OK / no joker / not required) · discard pile rule (free / only after opening / must be played at once) · jokers per meld · end at a **points limit ending in 1** (101, 501, 1001, 7001…) or after **N rounds** · turn timer · rami doubles penalties.
- Opening: each player who opens must beat the highest opening of the round (someone opened with 80: the next needs 81). The number to reach is always shown next to the piles.
- Rules: 2×54 cards (each deck has its own back) = 108 cards and 4 jokers, 14 cards each. Never opened = **100 points**. Swap jokers, add to any meld. Going out with a joker: give it to one opponent, who takes +50.
- Tunisian look: tables Sidi Bou Saïd, Café Chaouch, Médina, Kairouan, Djerba and Sahara · card backs Zellige, Khomsa, Hout, Yasmine, Mergoum and Classic, with a colour per deck · K/Q/J faces with crown, jasmine and chechia · darbuka sounds · confetti in the flag's colours.
- Interface in Tounsi (Derja), French or English.
- Quick reactions ("Yezzi!", "Sa77a!", "Brabbi!", 🫖, 🌶️…), chat, WhatsApp invite links, "💡" hint button, leaderboard, stats, game history, profile picture.
- Turn timer with auto-play, rejoin after a disconnect, and games survive a server restart.

## New in this version
- **Rules**: a card that fits on a meld already on the table can't be thrown (room setting, on by default). A player who never opened can still **finish without 71 points** if every card goes down at once, into new melds or onto the table's melds (counts as a rami). There is no shortcut for it: the player puts their groups aside, and the open button unlocks when the rest fits.
- **"Your turn" notifications** (Web Push, free) and a **Nudge** button. On iPhone, notifications need the app added to the home screen (iOS 16.4+).
- **Smart hand**: one-tap grouping of your combinations, glowing cards that fit on the table, and a plain-words reason when a selection isn't valid.
- **Weekly league** (3 pts per win + 1 per game, resets Monday, #1 is the *Bey du Ramy*) and **10 achievements**.
- **Café ambience** with a volume slider.
- **Disconnects**: a player who drops gets 25 s to come back, then a bot plays for them until they return.
- **QR code** invites, a **wake-up screen** with rule tips, and **illustrated K/Q/J** cards.
- **Clear scores**: ranking, why each player scored what they did, progress toward the limit, and running totals.
- **Chat bubbles** on the table and **live voice chat** (WebRTC, phone to phone).
- **Private or public rooms**: choose when you create a room (the host can switch later in the lobby). Public rooms appear in **Open tables**, where anyone can join; a full public lobby lets a newcomer take a bot's seat, and joining a public game in progress takes over a bot's hand. "Play now" picks the best open table or opens a new one.
- **Solo vs bots, offline**: the whole game runs on the phone with the shared engine. It works with no network, before signing in, and while the free server wakes up ("Play solo while you wait" on the loading screen). Your last profile and table style are kept on the phone, and an unfinished solo game can be resumed.
- **Daily deal**: one round against three hard bots, the same seeded deal for everyone each day (changes at midnight Tunis time), one try, ranked by penalty then turns. The deal is played on the server, so the hand and the bots' cards can't be peeked at.
- **Rating (Elo)**: games against other people move a skill rating (bots and players who took over a bot mid-game don't count). New "Rating" tab in the leaderboard.
- **Smarter bots**: hard (and partly medium) bots remember what each player picked up and threw, avoid feeding the next player, and value combinations whose missing cards are already gone.
- **Voice chat**: reconnects by itself (network change, app reconnect, server restart), deafen, per-person volume and "mute for me", live connection status per person.

### Notes
- Notification keys are generated automatically and stored in the database. To set your own, add `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and `VAPID_SUBJECT` (mailto:…) on Render.
- **Voice chat relay (TURN), recommended.** Audio goes phone to phone, but many 4G networks (CGNAT) block direct connections; a TURN relay fixes that. Without one, voice falls back to STUN only and some players won't hear each other. Free option with no credit card, ExpressTURN (free plan: 1000 GB a month, far more than voice chat for friends needs):
  1. Create a free account on https://www.expressturn.com (email only, pick the free plan).
  2. In the dashboard, note the **server address** (e.g. `relay1.expressturn.com:3478`), your **username** and your **password**.
  3. On Render (ramy-server → Environment) add:
     - `TURN_URLS` = `turn:relay1.expressturn.com:3478,turn:relay1.expressturn.com:3478?transport=tcp` (use the address from your dashboard)
     - `TURN_USERNAME` = your ExpressTURN username
     - `TURN_CREDENTIAL` = your ExpressTURN password
     then save (Render redeploys).
  4. Check: two phones on different networks (one on 4G) join voice and talk. Signed in, `GET /api/voice/ice` returns your `turn:` URLs with `"provider": "static"`.

  Alternatives: Metered (no card, 0.5 GB a month free: `METERED_DOMAIN`, e.g. `yourapp.metered.live`, + `METERED_API_KEY`), or Cloudflare Realtime TURN (needs a card: `CLOUDFLARE_TURN_KEY_ID` + `CLOUDFLARE_TURN_API_TOKEN`). If several are set, Cloudflare wins, then Metered, then `TURN_URLS`.
- **Keep the server awake in the evenings:** create a free job on https://cron-job.org that calls `https://<your-service>.onrender.com/health` every 10 minutes during your usual playing hours. Render's free plan includes 750 hours a month, which is enough for one always-on service.

## Run it locally

```bash
npm install
cp apps/server/.env.example apps/server/.env   # works as-is: embedded DB, login code shown on screen
npm run dev:server     # http://localhost:3001
npm run dev:web        # http://localhost:5173 (also on your Wi-Fi: http://<your-PC-IP>:5173)
npm test               # rules engine tests
```

With no `DATABASE_URL`, the server uses an embedded Postgres in `apps/server/.pglite/`. With `DEV_SHOW_CODE=1` and no email provider, the login code is shown right on the login screen.

## Deploy (free, no credit card)

### 1. Neon (database)
1. Sign up at https://neon.tech, then create a project (region: Frankfurt).
2. Copy the **connection string** (`postgresql://…?sslmode=require`).

### 2. Gmail (login emails from your own Gmail, 100/day free)
Render's free plan blocks SMTP, so emails are sent by a tiny Google Apps Script running in your Google account (over HTTPS).
1. Open https://script.google.com while logged in to the Gmail account that should send the codes, then **New project**.
2. Replace the code with the contents of `apps/server/gmail-relay.gs`, and change `SECRET` to a long random string.
3. **Deploy → New deployment →** gear icon **→ Web app**. Set *Execute as*: **Me**, *Who has access*: **Anyone**, then **Deploy**.
4. Click **Authorize access**, choose your account, then **Advanced → Go to (project) → Allow**. This screen appears because the script is yours and unpublished.
5. Copy the **Web app URL** (`https://script.google.com/macros/s/…/exec`).

> Alternatives: Brevo (`EMAIL_PROVIDER=brevo` + `BREVO_API_KEY`) or Resend (`EMAIL_PROVIDER=resend` + `RESEND_API_KEY`).
> Plain SMTP (`EMAIL_PROVIDER=smtp`, e.g. Gmail with an app password) works locally or on paid hosts, but not on Render's free plan.

### 3. GitHub
Push this folder to a new GitHub repository.

### 4. Render (game server)
1. https://render.com → **New → Blueprint**, then pick your repo. `render.yaml` is detected.
2. Fill in:
   - `DATABASE_URL`: the Neon connection string
   - `CLIENT_ORIGIN`: your Vercel URL (put a placeholder now, update it after step 5)
   - `GMAIL_SCRIPT_URL`: the Web app URL from step 2
   - `GMAIL_SCRIPT_SECRET`: the same secret you put in the script
3. Deploy, then check `https://<your-service>.onrender.com/health`.

### 5. Vercel (the app)
1. https://vercel.com → **Add New → Project**, then pick the repo.
2. **Root Directory: `apps/web`** (the Vite framework is detected).
3. Environment variable `VITE_SERVER_URL` = `https://<your-service>.onrender.com`
4. Deploy. Then go back to Render and set `CLIENT_ORIGIN` to the Vercel URL.

### 6. Play 🎉
Open the Vercel link on your phone:
- **Android (Chrome)**: "Install the app" button on the home screen, or menu ⋮ → Install.
- **iPhone (Safari)**: Share ⬆ → "Add to Home Screen".

Create a room and send the WhatsApp link to your friends.

> On Render's free plan the server goes to sleep after 15 minutes without players. The first visit wakes it up (around 50 s, and the app shows "Waking up the server…"). Games in progress are saved in Neon and resumed after it wakes up.
