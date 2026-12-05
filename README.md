# LEVERAGE × HQ

The club's private web app: community chat, Knowledge Hub, Finance Skill League, projects, events, news and economic calendar, and a market replay with practice money. Built to the v1.1 doc pack.

Stack: Next.js 16 (App Router) on Vercel Hobby, Supabase Free (Postgres, Auth, Storage, Realtime), club Gmail over SMTP for email.

## Run it locally

Needs Node 20+, Docker Desktop running, and the Supabase CLI (`npx supabase`).

```powershell
npm install
npx supabase start -x vector,imgproxy,supavisor
npm run db:reset
npm run dev
```

- `.env.local` already points at the local stack (ports 563xx so it doesn't clash with other Supabase projects). For a new machine, copy `.env.example` and fill it from `npx supabase status`.
- `npm run db:reset` wipes the local database, applies `supabase/migrations/` and loads demo data.
- App: http://localhost:3000 · Supabase Studio: http://127.0.0.1:56323 · Caught emails (Mailpit): http://127.0.0.1:56324

### Demo sign-ins (local only)

Every demo account uses the password in `scripts/seed.mjs`.

| Member ID | Role |
|---|---|
| `admin` | Super Admin |
| `aarav.k` | Admin |
| `meera.s` | Group Lead (Research) |
| `dev.p` | Content Editor |
| `tanvi.r` | Trading Moderator |
| `kabir.m`, `ananya.i`, `rohan.g`, `isha.n`, `vikram.j` | Member |

Never run `npm run seed` against production.

### Checks

```powershell
npm run typecheck
npm run lint
npm run build
node --no-warnings src/lib/market/market.check.ts
node "src/app/(app)/league/scoring.check.mjs"
node "src/app/(app)/news/rss.check.mjs"
```

## Deploy (when the accounts exist)

### 1. Supabase (free project)

1. Create a project at supabase.com. Note the project URL, anon key and service role key (Project Settings → API).
2. Link and push the schema:
   ```powershell
   npx supabase link --project-ref <your-project-ref>
   npx supabase db push
   ```
3. Authentication → Providers → Email: turn **off** "Allow new users to sign up" and "Confirm email". Members never sign themselves up; admins create them.
4. Free projects pause after a week with no traffic. Opening the app once a week keeps it awake.

### 2. Vercel (Hobby)

1. Import the repo. Framework: Next.js, root directory `leverage-hq` if the repo holds the whole folder.
2. Add the environment variables from `.env.example`:
   - `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`
   - `APP_URL` = the Vercel URL, for example `https://leverage-hq.vercel.app`
   - `APP_ENCRYPTION_KEY`: generate a fresh one, don't reuse the local key:
     `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`
3. Deploy.

### 3. First Super Admin

There is no sign-up page, so create the first admin from your machine with the production keys in `.env.production.local` (gitignored):

```powershell
$env:ADMIN_PASSWORD = "<a strong password>"; node --env-file=.env.production.local scripts/create-admin.mjs <member-id> "<Full name>"
```

Then sign in and add everyone else from **Admin → Members**. Share each initial password privately; members can change it under Profile.

### 4. Club Gmail (notifications)

1. On the club Google account, turn on 2-Step Verification, then create an App Password (Google Account → Security → App passwords).
2. In Vercel set `SMTP_HOST=smtp.gmail.com`, `SMTP_PORT=465`, `SMTP_SECURE=true`, `SMTP_USER` and `SMTP_FROM` to the club address, `SMTP_PASS` to the App Password.
3. Gmail allows about 500 emails a day, plenty for a club. Members without an email address still get in-app notifications.

### 5. Market replay

The market replays real historical intraday prices with the names changed and prices scaled. Members only ever see "Day N", never dates, and the server never sends prices from later than the current market minute.

1. **Build the data (offline, once).** The build scripts live in `market-data/`, which is gitignored on purpose: they and their `secret.json` (the real-name, multiplier and date mapping) must never be committed or uploaded. Output goes to `C:/tmp/leverage-data/out`.
2. **Load it.** With the target project's keys in your environment (for production, `.env.production.local`):

   ```powershell
   node --env-file=.env.production.local scripts/market-load.mjs C:/tmp/leverage-data/out
   ```

   This upserts the instruments, daily bars, index and corporate actions, and uploads about 2,900 gzipped day files (~200 MB) to the private `market` storage bucket. Add `--skip-existing` to resume an interrupted upload. It never reads `secret.json`.
   IPOs come from `ipos.csv` (built by `market-data/3-ipos.mjs`): each stock that listed by IPO inside the replay gets an issue price, lot size, subscription window and a computed GMP. Reloading keeps admins' GMP overrides and finished draws.
3. **Start it.** An admin opens **Admin → Market**, picks the starting day and presses **Start the market**. Four trading days play every day at 09:00, 12:00, 15:00 and 18:00 IST. Pause and resume from the same page; rules and charges (seeded with Groww's rates) are editable there too.

Futures and options (stages 3 and 4) need no extra data: contracts are priced on the server from the replayed underlying, futures at spot plus carry and options by Black-Scholes using volatility from the last 20 closes. Leverage 100 has weekly and monthly expiries; stocks have monthly ones.

There is no cron job: each account settles when it's next touched (fills, 15:20 intraday square-off, futures mark-to-market, expiries, loan interest, demergers, liquidation), and the leaderboard settles everyone when it's opened.

## Where things live

| Area | Path |
|---|---|
| Schema, access rules (RLS), storage | `supabase/migrations/` |
| Sign-in, roles, session | `src/proxy.ts`, `src/lib/auth.ts`, `src/app/login/` |
| Shared server helpers (forms, audit log, notifications + email) | `src/lib/server.ts` |
| Design tokens and UI kit (brand kit) | `src/app/globals.css`, `src/components/ui.tsx` |
| Pages | `src/app/(app)/<section>/` |

Roles: Super Admin and Admin manage everything; Group Leads run their group's projects; Content Editors publish to the Knowledge Hub; Trading Moderators have no extra powers yet; Members use everything else.

## Not built yet

- Profile photos elsewhere in the app (the photo shows only on the member's own card; chat and lists show initials)
- Document version history (replacing a file bumps the version and overwrites it)
- Scheduled reminder emails for task due dates (needs a cron job)
- Editing chat messages; highlighting search matches
- Deleting projects
- Event capacity is checked in the app, so two people RSVPing at the same instant could exceed it by one
- Virus scanning of uploads (type and size are limited instead)
