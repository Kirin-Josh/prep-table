# Preptablo

Mobile-first PWA for students: weekly timetable, reminders, deadlines and a study plan. See [SPEC.md](SPEC.md).

To plan study time, the student either lets the app find the gaps between classes, or picks **Morning**, **Afternoon** or **Evening** for each day ("I'll choose"; 06:00–12:00, 12:00–17:00, 17:00–21:30). Either way, sessions never land on a class or a commitment (`buildStudyPlan` in `packages/core/src/planner.ts`).

Once a study plan is built, the plan screen also shows the whole week as a picture (PNG, light theme) to download or share. It is drawn on a canvas in `apps/web/lib/timetableImage.ts`, which only the plan screen loads.

## Status

| Milestone | State |
| --- | --- |
| **M1** Core + local app | Done: `packages/core` (all §8 functions), Dexie data layer with outbox, all §7 screens, in-page reminders, PWA (offline precache, install, push handlers in the service worker). Edit class, overlap warning and delete-undo (M4) are in too. |
| M2 Accounts + sync | Code done and unit-tested against an in-memory server: Google and email-link sign-in, sync engine (pull, then push the outbox; last write wins), "Merge / Use account data" on first sign-in, sign-out with or without removing local data, `appwrite.json`. The §16 checks pass against the real project (`pnpm e2e:live`): phone → laptop and back in one sync each, offline edits upload by themselves when back online, and a second account sees none of the first's records. Still to try by hand: the real Google and email-link sign-in, and the "Merge / Use account data" choice that follows. |
| M3 Background reminders | Built, not yet live. Settings → "Remind me when the app is closed" subscribes the device (Web Push); the `billing` function keeps the subscription; once an hour (and after the app syncs a change) it works out each student's reminders for the next two hours with the app's own rules (`packages/core/src/reminders.ts`) into `reminder_queue`, and every minute it sends only the queued ones that are due, each once (`reminder_log`). The minute run costs one database read when nothing is due (the free plan allows 500,000 reads a month), plus "Your Plus ends tomorrow". It lives in `billing` because the free plan allows two functions. Needs the VAPID keys (see Payments). |
| M6 Free AI | In progress (SPEC §11). **Done:** `functions/ai-gateway` (Gemini, Groq and Claude adapters, routing and fallback, daily caps, monthly quotas, cache, answer checks, budget, cost logs), **F1 Snap your timetable** (photo, PDF or Word `.docx`; setup, Add, Settings) **F2 Quick add** (Week, Deadlines) **F3 Why this plan?** (Study plan) and **F5 Quiz taster** (Quiz tab; quizzes stay on the device), tested with the models mocked. Deployed to Appwrite; real timetables have been uploaded live. When Gemini is overloaded, photos and PDFs go to the next model in `AI_MODEL_FILES_FALLBACK`. A file covering several classes asks which one is yours. **Not yet:** Quick add tried live; the quiz deployed; the "done" tick and F4 recap; "Report a mistake"; beta consent and under-18 notice at sign-up. |
| M7 Plus | Started. **Done:** P1 **Exam countdown planner** (`/exam`, rules in `packages/core/src/exam.ts`, topics read by the gateway's `examTopics`), kept on the device only. Hidden until `NEXT_PUBLIC_PLUS_FOR_ALL=1` (app) and `PLUS_FOR_ALL=1` (function) open Plus for testing; both must be empty once it is on sale. **Payments (live in Notch Pay's sandbox, tested end to end on 2026-12-15; not yet on live keys):** `/plus` sells a week (700 F), a month (2,000 F) and a 6-week exam pass (2,500 F) by MTN MoMo or Orange Money through Notch Pay; `functions/billing` starts the payment, confirms it with Notch Pay (from the app's checks and from Notch Pay's signed webhook) and writes an `entitlements` row; the gateway and the app read Plus from there. During launch `/plus` shows checkout only at `/plus?test=1`. **Free trial (built, off):** 30 days of Plus once per account from sign-up (`TRIAL_DAYS` in `packages/core/src/billing.ts`); the app asks `billing` (`action: "trial"`) at its first sync after sign-in, so older accounts get theirs from the day it is switched on. **Not yet:** referral, reminders before Plus ends, reminders for exam sessions, P2–P4. |
| M5 French | Done: switch in Settings and on the first setup step; a French browser starts in French. Texts in `apps/web/messages/{en,fr}.json` (a test keeps them in step). Pages are built in English and `components/LanguageProvider.tsx` swaps in French, offline too. |

## Known gaps

- **JS budget:** `/week` loads 209.2 KB gzipped (201.7 before M6: commitment styling, session methods, the quick-add button, exam sessions and their texts) against the 170 KB budget (§13). React + Next.js alone are about 130 KB and Dexie 30 KB. Already trimmed with `zod/mini` and precompiled next-intl messages; Lucide icons add about 3 KB, the sync engine 2 KB. The Appwrite SDK is loaded only when signed in or signing in.
- **Under-18s and AI providers (checked 2026-12-12):** Gemini's API terms forbid apps "directed towards or … likely to be accessed by" under-18s, on free and paid keys alike, and Groq's agreement also requires users to be adults. So the AI features ask once "Are you 18 or older?" (`lib/age.ts`, kept as the account preference `adult`, changeable in Profile); under-18s keep the app without AI, and the gateway refuses accounts without `adult: true` (403 `age`). Anthropic allows apps that serve minors with extra safeguards, if that changes.
- Old Word files (`.doc`) and password-locked ones can't be read; the app says to save them as .docx or PDF.
- Push reminders with the app closed need VAPID keys and the `send-reminders` function (M3).

## Run it

Requires Node 20+ and pnpm.

```bash
pnpm install
pnpm dev                 # http://localhost:3000 (service worker off in dev)
pnpm test                # core + web data layer + sync engine (Vitest)

cd apps/web
pnpm build               # production build (webpack, needed by Serwist)
npx playwright install chromium
pnpm e2e                 # §16 checklist at 360 px against the production server
                         # The exam planner tests need a build with NEXT_PUBLIC_PLUS_FOR_ALL=1; the others run on either plan.
                         # (set PW_CHANNEL=chrome to use installed Chrome instead of Playwright's Chromium)
node scripts/js-budget.mjs http://localhost:3000/week   # gzipped first-load JS vs the 170 KB budget
node scripts/make-icons.mjs                             # remake every app icon from public/icons/preptablo-horizontal.svg
```

## Website (`apps/site`)

The marketing site: two static pages, English at `/` and French at `/fr`, with the texts in `lib/en.ts` and `lib/fr.ts`. No login, no database.

```bash
cd apps/site
pnpm dev          # http://localhost:3001
pnpm build        # plain files in out/; set NEXT_PUBLIC_SITE_URL to the site's address when building for the web
pnpm preview      # serves out/
pnpm og           # remakes the sharing images from the built page
pnpm e2e          # checks the built site: 360 and 1280 px, both languages and themes
```

The footer's contact address is `CONTACT_EMAIL` in `lib/site.ts`. The price section says Plus is free during launch: change it when `PLUS_FOR_ALL` is turned off.

## Email sign-in codes (`functions/billing`)

Appwrite's own sign-in emails come from a shared mail server and often land in spam or never arrive, and its own mail settings (SMTP) need a paid plan. So "Email me a sign-in code" asks the `billing` function, which emails a 6-digit code from getpreptable@gmail.com through Gmail. The student types it in the app; the function checks it and gives a one-minute Appwrite token, which `/auth/callback` turns into a session, as for Google. A new address gets an account the first time.

- Needs `GMAIL_APP_PASSWORD`: a Google App password for that Gmail account (myaccount.google.com → Security → 2-Step Verification → App passwords), saved as a **Secret** variable, in **Project settings → Variables** or **Functions → billing → Settings → Environment variables**. Then redeploy `billing`. `GMAIL_USER` changes the sending address. Without the password, asking for a code says sign-in isn't working, and Google still works.
- The function's key needs the `users.read` and `users.write` scopes (in `appwrite.json`), and the table `signin_codes` (no permissions: only the function reads it).
- A code works for 10 minutes and once; 5 wrong tries end it. One code a minute and 5 a day per address, 400 a day in all (Gmail sends about 500). Codes are stored only as hashes.

## Payments (`functions/billing`)

Plus is paid by Mobile Money through [Notch Pay](https://notchpay.co). The function needs two variables (see `functions/billing/.env.example`): `NOTCHPAY_PUBLIC_KEY` and `NOTCHPAY_WEBHOOK_SECRET`. They are set once for the project in **Project settings → Variables** (mark them **Secret**), and the function reads them only from its next deployment: redeploy it after changing one. A `pk_test` key means the sandbox, whatever else is set. Use the sandbox keys until Plus is on sale; Notch Pay's test numbers are 670000000 (MTN, approves), 670000002 (MTN, fails) and 690000000 (Orange, approves).

In the Notch Pay Business Suite, add a webhook to the function's address, https://preptable-billing.fra.appwrite.run/, for the `payment.complete`, `payment.failed`, `payment.canceled` and `payment.expired` events. The app also asks the function every 4 seconds while it waits, so a payment is confirmed even if a webhook is late.

Notch Pay names each payment itself (`trx.…`) and finds it only by that name: the function keeps it in `payments.providerRef` and matches webhooks by our reference (`merchant_reference`, `pt_…`). Each payment's steps are in the function's logs (**Functions → billing → Executions**).

```bash
pnpm --filter @timetable/fn-billing build   # bundles to functions/billing/dist/main.js
```

The same function sends reminders with the app closed. It needs `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` (Secret) and `VAPID_SUBJECT` (`mailto:` the contact address) in Project settings → Variables, the public key in the app too (`NEXT_PUBLIC_VAPID_PUBLIC_KEY`, a variable of the `preptable` site), and something to start it every minute. Appwrite's free plan only allows a timer every 60 minutes, so a free outside timer does it: a [cron-job.org](https://cron-job.org) job that sends `POST https://preptable-billing.fra.appwrite.run/` every minute with the header `x-cron-secret: <CRON_SECRET>` (a long random password, also a Secret variable `CRON_SECRET`). On a paid plan, the schedule `* * * * *` in **Functions → billing → Settings** does the same. Without the keys a run does nothing; a wrong or missing password gets 401.

Before charging real money:

1. In Notch Pay, switch to **Live** and add the same webhook again (webhooks and keys are separate in each mode).
2. Put the live public key and the live webhook's secret in the two variables, then redeploy `billing`.
3. Pay a week (700 F) with a real phone to see the MTN or Orange prompt arrive.
4. Empty `PLUS_FOR_ALL` (gateway and billing) and `NEXT_PUBLIC_PLUS_FOR_ALL` (app), and redeploy both, so `/plus` shows checkout to everyone.
5. Switch on the free trial: `TRIAL=1` on `billing`, `NEXT_PUBLIC_TRIAL=1` on the `preptable` site (the app); redeploy both. The website already says "30 days free". Every account, old or new, gets 30 days of Plus the next time it opens the app.

## Student feedback

The chat bubble on every screen of the app (**Send feedback**, `components/FeedbackBubble.tsx`) sends a problem or an idea, with up to three screenshots, straight to Appwrite. Read them in the console: **Databases → timetable → feedback** for the messages, **Storage → feedback** for the screenshots (each file's name starts with its message's row id; the row's `screenshots` column lists the file ids). `userId` is the student's id under **Auth**, where their email is, to answer them. Students can't read any of it back, not even their own.

## Hosting

Both functions (`ai-gateway`, `billing`) build on Appwrite from the GitHub branch: each one installs the workspace with pnpm and bundles itself (its entrypoint is `functions/<name>/dist/main.js`). A push doesn't redeploy them; start a new deployment from the branch.

The website runs at https://preptablo.com (site `getpreptable`; www.preptablo.com forwards there) and the app at https://app.preptablo.com (site `preptable`). The domain's DNS is managed in Appwrite (Organization > Domains); it was bought at LWS with its nameservers set to `ns1.appwrite.zone` and `ns2.appwrite.zone`. The old addresses, https://getpreptable.appwrite.network and https://preptable.appwrite.network, still work: students who never signed in keep their timetable in the browser at the address they used. Sign-in is allowed from localhost, preptable.appwrite.network and app.preptablo.com (Appwrite's free plan allows three web platforms).

The app is built from the `m6-free-ai` branch with `STATIC_EXPORT=1`, which writes plain files to `apps/web/out`. It isn't linked to GitHub: a push doesn't update it, so start a new deployment each time.

## Connect Appwrite (M2)

Without these settings the app runs local-only and Settings says sign-in isn't set up.

1. Create a project on [Appwrite Cloud](https://cloud.appwrite.io).
2. Copy `apps/web/.env.example` to `apps/web/.env.local` and fill in the endpoint and project ID. Put the same project ID in `appwrite.json`.
3. Create the database and tables from `appwrite.json` (§4.4: no hand-made changes):
   ```bash
   npm i -g appwrite-cli
   appwrite login
   appwrite push tables   # older CLIs: run `appwrite push` and pick the database and tables
   ```
4. In the Appwrite console:
   - **Overview → Platforms → Add platform → Web**: add `localhost` and the deployed hostname. Sign-in redirects only go to registered hostnames.
   - **Auth → Settings**: turn on **Magic URL** and **Google**. Google needs an OAuth client from Google Cloud Console; give Google the redirect URI the Appwrite Google dialog shows.
5. `pnpm dev`, open Settings → Account and sign in.

### AI gateway (M6)

Every AI call goes through the Appwrite Function `functions/ai-gateway` (§11.6). Which provider and model serve what is set by variables, listed in `functions/ai-gateway/.env.example`.

Try real photos and sentences first, without deploying:

```bash
cd functions/ai-gateway
cp .env.example .env            # git-ignored; add GEMINI_API_KEY
pnpm try C:/path/to/photo.jpg   # add "commitments" and/or "fr" after the path if needed
pnpm try C:/path/to/text.txt    # the text of a Word file
pnpm try quiz C:/path/to/notes.jpg   # or .pdf, or .txt
pnpm try topics C:/path/to/syllabus.pdf Physics   # exam planner; or .jpg, .txt
pnpm try plan fr               # explains a made-up study plan
pnpm try "Maths lundi et mercredi 8h-10h salle A12"   # quick add; needs GROQ_API_KEY too
```

Then deploy:

```bash
pnpm --filter @timetable/fn-ai-gateway build   # checks it bundles (functions/ai-gateway/dist/main.js)
appwrite push tables                            # ai_usage, ai_cache, classes.kind
```

Push the branch and start a new deployment of `ai-gateway` from it (see Hosting). In the console, **Project settings → Variables**, add the same variables as in `.env`, marked **Secret**. Keys live only there and in your local `.env`.

- **Fallbacks:** text goes to the other provider (`AI_PROVIDER_FALLBACK`, `AI_MODEL_FALLBACK`) when the first is overloaded. Groq can't read files, so photos and PDFs go to other Gemini models instead: `AI_PROVIDER_FILES_FALLBACK=gemini`, `AI_MODEL_FILES_FALLBACK=gemini-3.5-flash-lite,gemini-3.8-flash` (the first one that isn't the busy model). Each model has its own capacity, and Gemini often answers "high demand" (503) for a while.

- **Limits:** 3 photos and 30 quick adds a month on the free plan (`packages/core/src/ai.ts`), counted only when something was read; 40 attempts a day per user, failed ones included. Months are counted in UTC.
- **Daily caps:** set `AI_DAILY_CAP_GEMINI` / `AI_DAILY_CAP_GROQ` to the free tier's requests per day. Text moves to the other provider at 80 %, and free AI pauses at 95 %. Left empty, nothing is watched.
- **Budget:** `AI_MONTHLY_BUDGET` only works for models that have a price in `AI_PRICES`. The log marks calls without one as `unpriced`.
- **Privacy:** photos are never stored. Detected classes (not commitments) and the topics of a syllabus are cached, so classmates sending the same picture don't cost a call. Each answer waits in an `ai_cache` row only that student can read until the app has fetched it (an hour or so at most, cleared by the next request). Quick-add text is never kept, and phone numbers, emails and WhatsApp sender names are removed before it reaches a model. On Gemini's free tier Google may learn from inputs, so the upload screen says so; set `NEXT_PUBLIC_AI_BETA_NOTICE=0` once on paid keys.

Live checks (§16, M2) against that project, after `pnpm build`:

```bash
cd apps/web
pnpm e2e:live        # PW_CHANNEL=chrome to use installed Chrome
```

They use two test users (email + password, for testing only; the app itself offers Google and email links). The users are created on the first run and kept in `apps/web/e2e-live/.users.json`, which git ignores. Each run adds a few tagged rows to the test users' data; delete the users in the Appwrite console to clean up.

How it works: every write goes to Dexie and the outbox first (`lib/db/repo.ts`). When signed in, `lib/sync` pulls rows changed since the last pull (by server time, so device clocks don't matter), applies each one only if it is newer than the local copy, then uploads the outbox. Each row is created with read/update/delete for its owner only, so one user can never see another's data. The engine is in `lib/sync/engine.ts` and talks to a `Remote` interface; `lib/appwrite/remote.ts` is the Appwrite version and `test/sync.test.ts` uses an in-memory one.

## Layout

```
packages/core     Pure TypeScript: schemas (zod/mini), time-zone helpers, generator, planner,
                  freeTime, studyBlock, workload, nextClass, weekAsText, findOverlaps, reminder rules
apps/web          Next.js App Router
  app/(app)/      week, add, plan, plan/edit, deadlines (onboarding gate + tab bar in layout)
  app/setup       4-step first-time setup
  app/settings    reminders, account (sign-in, sync status, sign-out), theme, time zone, run setup again, clear all
  app/auth        sign-in return page: token → session, then "Merge / Use account data"
  lib/db          Dexie schema (§4.3), repositories (validate → write → outbox), live hooks
  lib/reminders   in-page reminders: 20 s timer, toast, beep, local reminder log
  lib/sync        sync triggers, engine (pull → push, last write wins), record ⇄ row mapping
  lib/appwrite    lazy SDK client, auth (Google, emailed code), the Appwrite Remote
  sw.ts           Serwist service worker: precache, offline fallback, push + notificationclick
```

The UI never talks to a backend directly: components call `lib/db/repo.ts`.
