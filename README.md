# LEVERAGE × HQ

The club's private web app: community chat, Knowledge Hub, Finance Skill League, projects, events, news and economic calendar, and a paper-trading lab. Built to the v1.1 doc pack.

Stack: Next.js 16 (App Router) on Vercel Hobby, Supabase Free (Postgres, Auth, Storage, Realtime), club Gmail over SMTP for email, Alpaca paper trading.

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
node "src/app/(app)/trading/_lib/rules.check.ts"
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

### 5. Alpaca (Trading Lab)

The Trading Lab is off for members until an admin ticks **Admin → Settings → Open the Trading Lab to members**. Only paper trading exists in the code; there is no live-trading path.

- **Demo now (admins only):** create an Alpaca paper account, generate a paper API key, and set `ALPACA_DEMO_KEY_ID` and `ALPACA_DEMO_SECRET_KEY`. Admins can then connect "demo mode" on `/trading`. Don't give these keys to members.
- **Members later:** register an OAuth app in Alpaca Connect with redirect URI `<APP_URL>/api/alpaca/callback`, wait for approval, then set `ALPACA_CLIENT_ID` and `ALPACA_CLIENT_SECRET` and open the switch. Each member then connects their own paper account; tokens are stored encrypted with `APP_ENCRYPTION_KEY`.

Keys go into `.env.local` or Vercel only, never into chat, code or commits.

## Where things live

| Area | Path |
|---|---|
| Schema, access rules (RLS), storage | `supabase/migrations/` |
| Sign-in, roles, session | `src/proxy.ts`, `src/lib/auth.ts`, `src/app/login/` |
| Shared server helpers (forms, audit log, notifications + email) | `src/lib/server.ts` |
| Design tokens and UI kit (brand kit) | `src/app/globals.css`, `src/components/ui.tsx` |
| Pages | `src/app/(app)/<section>/` |

Roles: Super Admin and Admin manage everything; Group Leads run their group's projects; Content Editors publish to the Knowledge Hub; Trading Moderators see the rule-compliance review (never theses or balances); Members use everything else.

## Not built yet

- Trading seasons, leaderboard and scoring for the Trading Lab
- Profile photos elsewhere in the app (the photo shows only on the member's own card; chat and lists show initials)
- Document version history (replacing a file bumps the version and overwrites it)
- Scheduled reminder emails for task due dates (needs a cron job)
- Editing chat messages; highlighting search matches
- Deleting projects
- Event capacity is checked in the app, so two people RSVPing at the same instant could exceed it by one
- Virus scanning of uploads (type and size are limited instead)
