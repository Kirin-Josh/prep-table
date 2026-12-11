# Timetable

Mobile-first PWA for students: weekly timetable, reminders, deadlines and a study plan. See [SPEC.md](SPEC.md).

Once a study plan is built, the plan screen also shows the whole week as a picture (PNG, light theme) to download or share. It is drawn on a canvas in `apps/web/lib/timetableImage.ts`, which only the plan screen loads.

## Status

| Milestone | State |
| --- | --- |
| **M1** Core + local app | Done: `packages/core` (all §8 functions), Dexie data layer with outbox, all §7 screens, in-page reminders, PWA (offline precache, install, push handlers in the service worker). Edit class, overlap warning and delete-undo (M4) are in too. |
| M2 Accounts + sync | Not started. Needs an Appwrite project. `lib/sync` already has the triggers; the outbox is filled on every write. |
| M3 Background reminders | Not started. Needs VAPID keys and the `send-reminders` function. The shared rules are in `packages/core/src/reminders.ts`. |
| M5 French | Not started. All strings are already in `apps/web/messages/en.json`. |

## Known gaps

- **JS budget:** `/week` loads 199.5 KB gzipped against the 170 KB budget (§13). React + Next.js alone are about 130 KB and Dexie 30 KB. Already trimmed with `zod/mini` and precompiled next-intl messages; Lucide icons add about 3 KB.
- Sign-in, sync and push reminders with the app closed need an Appwrite project and VAPID keys (M2/M3).

## Run it

Requires Node 20+ and pnpm.

```bash
pnpm install
pnpm dev                 # http://localhost:3000 (service worker off in dev)
pnpm test                # core + web data layer (Vitest)

cd apps/web
pnpm build               # production build (webpack, needed by Serwist)
npx playwright install chromium
pnpm e2e                 # §16 checklist at 360 px against the production server
                         # (set PW_CHANNEL=chrome to use installed Chrome instead of Playwright's Chromium)
node scripts/js-budget.mjs http://localhost:3000/week   # gzipped first-load JS vs the 170 KB budget
node scripts/make-icons.mjs                             # regenerate PWA icons
```

## Layout

```
packages/core     Pure TypeScript: schemas (zod/mini), time-zone helpers, generator, planner,
                  freeTime, studyBlock, workload, nextClass, weekAsText, findOverlaps, reminder rules
apps/web          Next.js App Router
  app/(app)/      week, add, plan, plan/edit, deadlines (onboarding gate + tab bar in layout)
  app/setup       4-step first-time setup
  app/settings    reminders, theme, time zone, run setup again, clear all
  lib/db          Dexie schema (§4.3), repositories (validate → write → outbox), live hooks
  lib/reminders   in-page reminders: 20 s timer, toast, beep, local reminder log
  lib/sync        sync triggers (M2 fills in push/pull)
  sw.ts           Serwist service worker: precache, offline fallback, push + notificationclick
```

The UI never talks to a backend directly: components call `lib/db/repo.ts`.
