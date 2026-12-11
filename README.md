# Timetable

Mobile-first PWA for students: weekly timetable, reminders, deadlines and a study plan. See [SPEC.md](SPEC.md).

Once a study plan is built, the plan screen also shows the whole week as a picture (PNG, light theme) to download or share. It is drawn on a canvas in `apps/web/lib/timetableImage.ts`, which only the plan screen loads.

## Status

| Milestone | State |
| --- | --- |
| **M1** Core + local app | Done: `packages/core` (all §8 functions), Dexie data layer with outbox, all §7 screens, in-page reminders, PWA (offline precache, install, push handlers in the service worker). Edit class, overlap warning and delete-undo (M4) are in too. |
| M2 Accounts + sync | Code done and unit-tested against an in-memory server: Google and email-link sign-in, sync engine (pull, then push the outbox; last write wins), "Merge / Use account data" on first sign-in, sign-out with or without removing local data, `appwrite.json`. **Not yet run against a real Appwrite project** (see "Connect Appwrite" below); the two-device and two-account checks of §16 need one. |
| M3 Background reminders | Not started. Needs VAPID keys and the `send-reminders` function. The shared rules are in `packages/core/src/reminders.ts`. |
| M5 French | Not started. All strings are already in `apps/web/messages/en.json`. |

## Known gaps

- **JS budget:** `/week` loads 201.7 KB gzipped against the 170 KB budget (§13). React + Next.js alone are about 130 KB and Dexie 30 KB. Already trimmed with `zod/mini` and precompiled next-intl messages; Lucide icons add about 3 KB, the sync engine 2 KB. The Appwrite SDK is loaded only when signed in or signing in.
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
                         # (set PW_CHANNEL=chrome to use installed Chrome instead of Playwright's Chromium)
node scripts/js-budget.mjs http://localhost:3000/week   # gzipped first-load JS vs the 170 KB budget
node scripts/make-icons.mjs                             # regenerate PWA icons
```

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
  lib/appwrite    lazy SDK client, auth (Google, magic link), the Appwrite Remote
  sw.ts           Serwist service worker: precache, offline fallback, push + notificationclick
```

The UI never talks to a backend directly: components call `lib/db/repo.ts`.
