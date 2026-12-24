# Preptablo (Student Timetable App): Build Specification

Version 2.1 (full-stack web, PWA, with AI features and a paid plan). Supersedes the v1.0 single-file prototype spec.
Status: ready to build. Owner: Kirin.

---

## 1. Summary

A mobile-first Progressive Web App that helps students build a weekly class timetable, get reminders (even with the browser closed), track homework and exam deadlines, and get a personal study plan. AI features turn the student's own material (timetable photos, notes, syllabus) into plans and practice: a few are free to win students over, the rest are in the paid **Plus** plan.

Version 2 keeps every v1 behaviour, adds accounts, sync and background reminders, and is structured so a native mobile client can be added later against the same backend.

### 1.1 Goals

- Zero to a working weekly timetable in under two minutes.
- Works with **no account** and **no network** after first load. Signing in only adds sync and backup.
- Reminders before classes and deadlines that arrive when the app is closed (Web Push).
- Fast on low-end Android phones and weak connections (Cameroon first).
- One backend that a future Flutter or Capacitor app can reuse unchanged.
- Free AI features that students love, leading naturally to the paid Plus plan (§11), without ever locking the core timetable.

### 1.2 Non-goals (v2)

- Native app store builds (planned, see §17).
- Multi-week or date-specific class scheduling (timetable still repeats weekly).
- School system or Google Calendar integration (ICS export comes later).
- Teacher/admin roles.
- An open-ended AI chat tutor (cost and safety); AI features are structured tasks only.

---

## 2. Tech stack

| Layer | Choice | Notes |
| --- | --- | --- |
| Framework | Next.js (App Router), TypeScript strict | Latest stable at init |
| UI | Tailwind CSS v4 + CSS variable tokens (§8.8), Lucide icons | Light by default; dark when chosen in Settings. The website is light only |
| Fonts | Bricolage Grotesque (headings), Inter (body) | via `next/font`, system fallback |
| Local data | IndexedDB through **Dexie** (+ `dexie-react-hooks`) | Source of truth on the device |
| Backend | **Appwrite Cloud** (Auth, Databases, Functions) | Self-hostable later |
| Algorithms | `packages/core` (pure TypeScript, no DOM, no Appwrite) | Portable to Dart later |
| PWA | Service worker via **Serwist** (`@serwist/next`) | Offline shell + push handler |
| Push | Web Push (VAPID) with the `web-push` library in an Appwrite Function | |
| i18n | `next-intl`, English and French (the choice is `profile.locale`; first visit follows the browser) | All strings in message files from day one |
| Validation | Zod | Shared between forms, sync and functions |
| Tests | Vitest (core + data), Playwright (e2e, 360px viewport) | |
| Package manager | pnpm workspaces | |
| Hosting | Vercel (web) | Appwrite Sites is an alternative |

---

## 3. Repository layout

```
timetable/
├─ apps/
│  └─ web/                     Next.js app
│     ├─ app/
│     │  ├─ (app)/week/        Week view (home)
│     │  ├─ (app)/plan/        Study plan summary + workload
│     │  ├─ (app)/plan/edit/   Study plan questions
│     │  ├─ (app)/deadlines/   Deadlines list
│     │  ├─ (app)/add/         Add a class / Generate my week
│     │  ├─ (app)/notes/       Notes, quizzes, flashcards (AI)
│     │  ├─ (app)/study/[id]/  Session coach (Plus)
│     │  ├─ plus/              Plans, trial, checkout
│     │  ├─ setup/             First-time setup (4 steps)
│     │  ├─ settings/          Reminders, account, theme, language, export, reset
│     │  ├─ auth/callback/     Magic link / OAuth return
│     │  └─ layout.tsx
│     ├─ components/
│     ├─ lib/
│     │  ├─ db/                Dexie schema, repositories
│     │  ├─ sync/              Sync queue + pull/push
│     │  ├─ appwrite/          Client, auth helpers
│     │  ├─ reminders/         In-page scheduler, push subscription
│     │  ├─ ai/                Client for ai-gateway, quota display, image downscale
│     │  ├─ billing/           Entitlement checks, checkout
│     │  └─ time.ts            Day/time helpers (see §6)
│     ├─ messages/en.json
│     ├─ public/manifest.webmanifest
│     └─ sw.ts                 Service worker (Serwist)
├─ packages/
│  └─ core/                    generator, planner, freeTime, workload, copyAsText
│     ├─ src/
│     └─ test/
├─ functions/
│  ├─ send-reminders/          Scheduled every minute
│  ├─ cleanup/                 Daily: prune reminder log, dead push subscriptions, old uploads
│  ├─ ai-gateway/              All AI calls: entitlement, quota, model call, validation
│  ├─ weekly-recap/            Scheduled: Sunday recap per user
│  └─ billing/                 Mobile Money payments (Notch Pay): start, check, webhook → entitlements
├─ appwrite.json               Appwrite CLI project config (databases, functions)
└─ SPEC.md
```

Rule: **UI never talks to Appwrite directly.** Components call repositories in `lib/db`, which write to Dexie and enqueue sync. Swapping the backend touches `lib/sync` and `lib/appwrite` only.

---

## 4. Data model

### 4.1 Shared rules

- IDs are client-generated UUID v4 strings (works offline; same ID locally and in Appwrite).
- Every record has `userId` (empty string until sign-in), `updatedAt` (epoch ms, set on every write) and `deletedAt` (epoch ms or null; soft delete for sync).
- Days: `0` = Monday … `6` = Sunday. Times: `"HH:MM"` 24-hour, in the user's time zone.

### 4.2 Entities

```ts
Profile {
  id: string                // = userId once signed in, "local" before
  name: string              // optional, from setup
  level: "secondary" | "university" | "self"
  timeZone: string          // IANA, e.g. "Africa/Douala"; detected, editable
  leadMinutes: 0 | 5 | 10 | 15 | 30   // 0 = class reminders off
  locale: "en" | "fr"
  theme: "system" | "light" | "dark"
  onboarded: boolean
  generator: GeneratorInputs | null  // last generator answers
  updatedAt: number
}

Class {
  id: string; userId: string
  kind: "class" | "commitment"   // commitment = work, chores, church, sport… (§9.4); default "class"
  name: string              // 1..60 chars
  day: 0..6
  start: "HH:MM"; end: "HH:MM"      // end > start
  room: string              // 0..40 chars
  color: string             // hex from palette
  planId: string | null     // set on study-plan sessions
  updatedAt: number; deletedAt: number | null
}

Task {
  id: string; userId: string
  title: string             // 1..120 chars
  kind: "homework" | "exam"
  subject: string           // optional
  dueAt: number             // epoch ms (absolute instant)
  done: boolean
  updatedAt: number; deletedAt: number | null
}

PlanInputs {
  id: string; userId: string
  levels: Record<subject, 1 | 2 | 3>   // 3 struggling, 2 getting there, 1 strong
  exams: Record<subject, "YYYY-MM-DD" | "">
  focus: "morning" | "afternoon" | "evening"
  hoursPerWeek: number      // 1..30
  weekends: boolean
  sessionMinutes: 30 | 45 | 60 | 90
  freeTime?: (Window[] | Window | null)[] | null   // Mon..Sun, Window = { from: "HH:MM"; to: "HH:MM" }: the parts of the day the student picked ("I'll choose": morning 06:00–12:00, afternoon 12:00–17:00, evening 17:00–21:30; touching parts joined); a single Window is read from older saves; null = find free time
  updatedAt: number
}

Plan {
  id: string; userId: string
  inputsId: string
  summary: string           // sentence shown on the plan card
  sessionCount: number; minutes: number
  unplaced: string[]        // subjects whose sessions did not fit
  createdAt: number; updatedAt: number; deletedAt: number | null
}

GeneratorInputs {
  subjects: { name: string; perWeek: number }[]   // perWeek 1..7
  days: boolean[6]          // Mon..Sat
  dayStart: "HH:MM"; dayEnd: "HH:MM"
  sessionMinutes: number; breakMinutes: number
}
```

AI and plan entities (synced like the others unless marked server-only):

```ts
Note {
  id; userId; subject: string; title: string
  fileId: string | null       // Appwrite Storage, bucket "uploads"
  text: string                // extracted text, ≤ 20,000 chars
  createdAt; updatedAt; deletedAt
}

Topic {
  id; userId; subject: string; name: string
  examTaskId: string | null   // the exam Task it belongs to, if any
  readiness: number           // 0..100, from quiz results
  lastReviewedAt: number | null
  updatedAt; deletedAt
}

Card {                        // flashcard, spaced repetition (SM-2 style)
  id; userId; topicId; noteId
  front: string; back: string
  dueAt: number; intervalDays: number; ease: number
  updatedAt; deletedAt
}

Quiz {
  id; userId; noteId; topicId
  questions: { q: string; choices: string[4]; answer: 0..3; why: string }[]   // 5–10
  score: number | null        // 0..100 once taken
  takenAt: number | null
  createdAt; updatedAt; deletedAt
}

ExamPlan {                    // Plus: exam countdown planner. Today on this device only (Dexie), like quizzes; synced with M7
  id; examTaskId              // hidden while that Task is deleted
  subject; date: "YYYY-MM-DD"
  topics: { id; name; covers; size: 1..3; level: 1..3 }[]   // in teaching order
  settings: { focus; weekends; sessionMinutes; perDay: 1..3 }
  sessions: { id; kind: "learn" | "review" | "practice" | "final"; topicIds; date; start; end; done }[]
                              // dated, so not Class records, which repeat every week
  left: string[]              // topics that found no time
  createdAt; updatedAt
}
```

Server-only:

```ts
Entitlement { id; userId; plan: "free" | "plus"; source: "trial" | "purchase" | "referral" | "school"; startsAt; expiresAt }
            // current plan = any entitlement with startsAt ≤ now < expiresAt and plan "plus"; else free
AiUsage     { id; userId; feature: AiFeature; period: "YYYY-MM" | "YYYY-Www"; count: number }   // unique (userId, feature, period)
AiCache     { id; hash: string; feature: AiFeature; result: string; createdAt }   // sha256 of normalised input
Payment     { id; userId; provider: string; providerRef: string; product: "week" | "month" | "exam_pass";
              amount: number; currency: "XAF"; status: "pending" | "paid" | "failed"; createdAt; paidAt }
Referral    { id; code: string; inviterId; inviteeId | null; status: "sent" | "joined" | "rewarded"; createdAt }
Upsell      { id; userId; placement: string; shownAt; action: "dismissed" | "opened" | "started_trial" | null }
PushSubscription { id; userId; endpoint; p256dh; auth; userAgent; createdAt; lastOkAt }
ReminderLog      { id; userId; refId; kind: "class" | "task24h" | "task1h"; occurrence: string; sentAt }
                 // unique on (userId, refId, kind, occurrence); occurrence = local date "YYYY-MM-DD" for classes, dueAt for tasks
```

### 4.3 Dexie schema (v1)

```ts
db.version(1).stores({   // AI tables can arrive as version(2) in M6
  profile:  "id",
  classes:  "id, day, planId, updatedAt, deletedAt",
  tasks:    "id, dueAt, done, updatedAt, deletedAt",
  planInputs: "id, updatedAt",
  plans:    "id, updatedAt, deletedAt",
  notes:    "id, subject, updatedAt, deletedAt",
  topics:   "id, subject, examTaskId, updatedAt, deletedAt",
  cards:    "id, topicId, dueAt, updatedAt, deletedAt",
  quizzes:  "id, noteId, topicId, updatedAt, deletedAt",
  examPlans: "id, examTaskId, updatedAt, deletedAt",
  entitlement: "userId",               // read-only local copy of the current plan
  outbox:   "++seq, table, recordId",   // pending sync ops
  meta:     "key"                        // lastPulledAt, etc.
});
```

### 4.4 Appwrite

- Database `timetable`. One collection/table per entity in §4.2 (`profiles`, `classes`, `tasks`, `plan_inputs`, `plans`, `notes`, `topics`, `cards`, `quizzes`, `exam_plans`, `push_subscriptions`, `reminder_queue`, `reminder_log`, `entitlements`, `ai_usage`, `ai_cache`, `payments`, `referrals`, `upsells`).
- Storage bucket `uploads`: images and PDFs ≤ 10 MB, owner-only, originals deleted after 30 days (extracted text is kept in `Note.text`).
- Row/document-level security ON. Each record created with read/update/delete for `Role.user(userId)` only.
- `push_subscriptions`, `reminder_log`, `entitlements`, `ai_usage`, `payments`, `referrals`: readable by the owner, written only by functions (API key). `reminder_queue`: functions only. `ai_cache` and `upsells`: functions only, except answers on their way to a student (§11.6).
- `feedback` (table and storage bucket, "Send feedback", the chat bubble on every screen): any signed-in student can add, nobody can read back; the owner reads them in the Appwrite console.
- Indexes: `classes(userId, updatedAt)`, `tasks(userId, updatedAt)`, `tasks(done, dueAt)`, `reminder_log` unique `(userId, refId, kind, occurrence)`.
- Define everything in `appwrite.json` and deploy with the Appwrite CLI. No hand-made console changes.

---

## 5. Sync

- **Local first.** Every write: validate with Zod → write Dexie → append to `outbox`.
- **Push:** when online and signed in, drain `outbox` in order (upsert by `id`; soft deletes are updates). Retry with backoff; keep the op on failure.
- **Pull:** fetch records with `updatedAt > meta.lastPulledAt` for each table, then apply.
- **Conflicts:** last write wins on `updatedAt`, per record.
- **Triggers:** app start, sign-in, `online` event, tab focus, and every 5 minutes while open.
- **First sign-in on a device with local data:** upload all local records, set their `userId`, then pull. If the account already has data, ask once: "Merge" (default) or "Use account data".
- Sign-out keeps local data unless the user chooses "Remove data from this device".

---

## 6. Time rules

- Classes are weekly and local: `(day, "HH:MM")` in `profile.timeZone`.
- Tasks are absolute instants (`dueAt`).
- One helper module (`lib/time.ts`, mirrored in the function) converts "now" to `{day, minutes}` in the user's zone. Never use the server's local time.
- The week starts on Monday. The app opens on today's tab.

---

## 7. Screens

Designs: the "Student Timetable App" Design canvas (10 artboards: 6 core screens, then Snap, Quick add, Quiz taster + Plus preview, Plus); tokens and components in §8. Bottom tab bar on Week, Study plan, Quiz, Deadlines and Profile. Mobile layout, max content width 720px, safe-area padding.

| Route | Screen | Key behaviour |
| --- | --- | --- |
| `/setup` | First-time setup, 4 steps | Shown when `onboarded` is false and there are no classes or tasks. Steps: name + level → subjects → days/hours/session/break → reminder lead time + notification permission. Finish runs the generator. "Skip setup" sets `onboarded`. |
| `/week` | Week (home) | Next-class banner (looks 7 days ahead). Day tabs Mon–Sun, today marked. Classes sorted by start; study-plan sessions dashed. Free time ≥30 min between 08:00 and 20:00 with "+ Study block". Copy week as text. FAB → `/add`. |
| `/add` | Add a class / Generate my week | Tab 1: subject, day, start, end, room; colour auto. Tab 2: generator inputs with warning that it replaces all classes. |
| `/plan` | Study plan | Shown once a non-study class exists. Summary card, sessions per subject, unplaced warning, sessions one day at a time (tap one for its method and reasons, §9.5), weekly workload bars, "Change my answers". |
| `/plan/edit` | Plan questions | Comfort per subject + optional exam date, focus time, hours/week stepper, weekends switch, session length. "Build my plan". |
| (first visit) | Intro | After setup, a short tour lights up each button on Week (or Study plan) and says what it does. "Skip intro" or Escape ends it; shown once per device, and again from Settings. |
| `/exam/new` | New exam plan (Plus) | Three steps: the exam (from Deadlines or new), its topics (file, pasted text or typed), check them with how well each is known, session length, sessions a day, weekends. Shows how many sessions fit while answers change. |
| `/exam?id=` | Exam plan (Plus) | Days left, progress, next session and how to use it; sessions by date to tick; "Move them to new times" when some were missed or now overlap something; topics that didn't fit. Reached from `/plan` and from the exam in `/deadlines`; this week's sessions also show on `/week`. |
| `/deadlines` | Deadlines | Add homework/exam, list (pending first, then by due), due labels, ≤24 h in warning colour, tick done, delete. |
| `/profile` | Profile | Initials, name, school level and account on a card with weekly classes, planned study and open deadlines; edit name, level and time zone; account (sign in/out, sync). |
| `/settings` | Settings | Reminders lead time + "Test reminder", push on/off per device, theme, language, export (later), "Run setup again", "Clear all" (two-tap confirm). |

AI and Plus screens (designs to add to the canvas):

| Route | Screen | Key behaviour |
| --- | --- | --- |
| `/setup`, `/add` | "Snap your timetable" button | Camera or gallery → preview of detected classes → edit → save. |
| `/week`, `/deadlines` | Quick-add bar | One text field: "Maths Mon and Wed 8–10 Room A12" or a pasted WhatsApp message → proposed classes or deadline → confirm. |
| `/plan` | "Why this plan?" | Button under the summary card; opens a sheet with a plain-language explanation and one tip. The app works out the facts (`planFacts`), the AI only words them. |
| `/week` (Sunday) | Weekly recap card | One paragraph: done vs planned, what improved, next week's focus. |
| `/notes` | Quiz (tab) | F5 today: "New quiz" from a photo, PDF, Word file or typed text; one question at a time with the reason and the line of the notes; score; list of quizzes. On this device only. With P3: notes by subject with readiness per topic, synced. |
| `/notes/[id]` | Quiz and flashcards | Take the quiz, see answers with explanations, review due cards. |
| `/study/[id]` | Session coach (Plus) | 45-minute agenda for a study block, questions, rate the session at the end. |
| `/plus` | Plus | What Plus adds (shown with the student's own data), prices, trial, Mobile Money checkout, referral code. |

v2 additions over v1: **edit a class** (tap a class card → same form, prefilled) and **overlap warning** on save (non-blocking: "Overlaps Physics 13:00–14:30. Save anyway?").

---

## 8. Design

Source of truth for layout: the **Student Timetable App** Design canvas, https://claude.ai/artifact/Gs5ReTnTtawccFWhrVz3TQ (artboards: Setup, Week, Add a class, Study plan, Plan questions, Deadlines).

In the repo: `design/screens/*.png` (one image per screen, 2×) and `design/source/` (the canvas's artboard files). See `design/README.md` for which image goes with which route. This section turns it into tokens and components so the code matches it. Light theme is designed; dark values below are the proposed mapping, to be checked on screen.

### 8.1 Look

Palette name: **Kaba**, after the kaba, the loose dress in bold printed fabric worn across Cameroon. A cool, light grey background with white cards and hairline borders; deep indigo as the single action colour and for the two hero blocks (next-class banner, plan summary card); a bright market orange used only to mark "now / next" and today. Near-black indigo ink for text and for selected tabs and chips. No gradients, no shadows except the selected segment in a segmented control. No emoji; stroke icons only.

### 8.2 Colour tokens

| Token | Light | Dark | Use |
| --- | --- | --- | --- |
| `--bg` | `#F2F2F5` | `#101125` | Page background |
| `--surface` | `#FFFFFF` | `#191A33` | Cards, inputs, nav bar |
| `--surface-2` | `#E7E7EE` | `#23244A` | Free-time rows, segmented track, info notes |
| `--border` | `#E1E1E8` | `#2D2E55` | Card and input borders, dividers |
| `--border-strong` | `#B4B5C6` | `#4A4B78` | Dashed plan sessions, unchecked radios, switch off |
| `--ink` | `#191A3A` | `#EDEDF7` | Primary text; fill of selected tabs and chips (text on it: `--surface`) |
| `--muted` | `#5A5C78` | `#A9AAC8` | Secondary text, inactive nav |
| `--subtle` | `#7C7E96` | `#7F80A3` | Placeholders and disabled text only |
| `--accent` | `#2E2F8F` | `#8F91FF` | Primary buttons, FAB, active nav, links |
| `--on-accent` | `#FFFFFF` | `#101125` | Text/icons on accent |
| `--accent-soft` | `#E8E8F7` | `#25265A` | Selected option card, homework badge |
| `--accent-soft-ink` | `#2E2F8F` | `#C3C4FF` | Text on accent-soft |
| `--inverse` | `#2E2F8F` | `#25265A` | Next-class banner, plan summary card |
| `--on-inverse` | `#FFFFFF` | `#EDEDF7` | Text on inverse |
| `--on-inverse-muted` | `#CDCEF2` | `#B9BAE6` | Secondary text on inverse |
| `--highlight` | `#FF7A1A` | `#FF7A1A` | "Next" time tile, today mark (text on it: `#191A3A` in both themes) |
| `--warn-bg` | `#FFF1E6` | `#33200F` | Due ≤ 24 h card, warnings, exam-date pill |
| `--warn-border` | `#FFC79E` | `#7A3D12` | Border of due-soon card |
| `--warn-ink` | `#B33F00` | `#FFB27A` | Text on warn-bg |

All text pairs meet 4.5:1. Orange is never used for text on white (it fails contrast); it is a fill with ink text on top, or a small mark.

**Subject palette** (assigned in order, cycles after 8). Used for the class colour bar, dots and plan bars, never for text. No orange in it, so a subject never looks like the "now" marker.

| # | Light | Dark |
| --- | --- | --- |
| 1 | `#2563EB` blue | `#6D9BF5` |
| 2 | `#059669` green | `#34D399` |
| 3 | `#7C3AED` violet | `#B39DFA` |
| 4 | `#0D9488` teal | `#2DD4BF` |
| 5 | `#DB2777` pink | `#F58BC0` |
| 6 | `#DC2626` red | `#F87171` |
| 7 | `#475569` slate | `#94A3B8` |
| 8 | `#8B5E34` brown | `#C89B6D` |

### 8.3 Typography

Display: **Bricolage Grotesque** 700. Body/UI: **Inter** 400/500/600.

| Style | Font | Size / line | Weight | Notes |
| --- | --- | --- | --- | --- |
| `display` | Bricolage | 32 / 38 | 700 | Setup step title; letter-spacing −0.02em |
| `title` | Bricolage | 30 / 36 | 700 | Screen titles (Week, Study plan, Deadlines); −0.02em |
| `bar-title` | Bricolage | 20 / 26 | 700 | Centered title on sub-screens |
| `section` | Bricolage | 18 / 24 | 700 | "Friday · today", "Weekly workload" |
| `stat` | Bricolage | 30 / 36 | 700 | Numbers on the plan card |
| `body-lg` | Inter | 16 / 22 | 500 | Inputs, primary buttons (600) |
| `body` | Inter | 15 / 20 | 600 | Card titles |
| `body-sm` | Inter | 14 / 20 | 400–600 | Labels, helper copy |
| `meta` | Inter | 13 / 18 | 400–500 | Rooms, dates, counts |
| `nav` | Inter | 12 / 16 | 500 (600 active) | Tab bar labels |
| `caps` | Inter | 11–13 | 600–700 | Uppercase, +0.04–0.06em: day tabs, "FREE TIME", badges |

Minimum input font size 16 px (prevents iOS zoom).

### 8.4 Spacing, size, radius

- Screen padding: 20 px sides, 16 px top. Bottom padding clears the fixed bar (96–104 px).
- Spacing steps: 4, 6, 8, 10, 12, 14, 16, 20, 24.
- Heights: input 52, primary button 56, secondary button 52, icon button 44, segment 44, chip/small button 40–44, day tab 64, FAB 56, bottom nav 76 (+ safe area).
- Radius: 6 badge, 10 segment, 12 small button/note, 14 input/icon button/day tab/option tile, 16 card/primary button, 18 banner/FAB, 20 summary card.
- Borders: 1 px `--border`; selected option card 2 px `--accent`; plan session 1.5 px dashed `--border-strong`.

### 8.5 Icons

Lucide (`lucide-react`), 2 px stroke, 18–22 px, `currentColor`. Used: calendar (Week, date), book (Study plan), check-square (Deadlines), plus, chevron-left, copy, trash, clock, bell, briefcase/graduation-cap/dumbbell etc. only if subject icons are added later. Icon-only buttons always get `aria-label`.

### 8.6 Components

| Component | Spec |
| --- | --- |
| `AppBar` | Main screens: meta line (13 px muted) above `title`, optional 44 px icon button right. Sub-screens: back icon button (44, radius 14, bordered) · centered `bar-title` · 44 px spacer. |
| `BottomNav` | 3 tabs (Week, Study plan, Deadlines), fixed, `--surface`, top border, icon 22 + label 12. Active: `--accent`, weight 600, `aria-current="page"`. |
| `NextClassBanner` | `--inverse` block, radius 18, padding 14/16. Left: 48×48 `--highlight` tile with "NEXT" (10 px caps) and time (15 px Bricolage). Right: "Today at 13:00 · in 1 h 20 min" (12 px), subject (17 px 600), room (13 px). |
| `DayTabs` | 7-column grid, gap 4, each 64 tall: weekday caps 11 px + date 16 px Bricolage + 14×3 mark on today in `--highlight`. Selected: `--ink` fill, `--surface` text. `role="tablist"`. |
| `ClassCard` | Row: time column 52 px (start 600 / end muted, 13 px) · 10×36 colour bar radius 5 · name (15/600, ellipsis) + room or "Study plan session" (13 muted) · 44 px delete icon. Normal: `--surface` + border, radius 16. Plan session: transparent + dashed border. Tap opens edit. |
| `FreeTimeRow` | `--surface-2`, radius 14, padding 4/4/4/14: "11:15–13:00 · 1 h 45 min" + white 40 px button "+ Study block" in `--accent` text. |
| `EmptyDay` | Dashed `--border-strong` box, radius 16, centered title + one line. |
| `Fab` | 56×56, radius 18, `--accent`, plus icon; bottom 92 px (above nav), right 20. |
| `TextField` | Label 14/600 above (optional hint in muted 400), input 52 tall, radius 14, `--surface`, border; focus: 2 px `--accent` ring. Errors: 13 px `--warn-ink` below with `role="alert"`. |
| `SegmentedControl` | Track `--surface-2` radius 16 padding 4; segments 44 tall radius 12; selected `--surface` with a 1 px shadow. Used for "One class / Generate my week". |
| `ChoiceChips` | Equal grid of 44–48 px buttons radius 10–12. Selected: `--ink` fill, `--surface` text. Unselected: `--surface`/`--bg` + border. Used for day picker, comfort level, session length, focus time (with a 12 px sub-label). `aria-pressed` or radio roles. |
| `OptionCard` | Setup level choice: 16 px padding, radius 16, 2 px border; 22 px radio; title 16/600 + hint 13 muted. Selected: `--accent-soft` fill, `--accent` border. |
| `Stepper` | Row card: label left, `−` value `+` right; buttons 44×44 radius 12. |
| `Switch` | 48×28 track radius 14 (`--accent` on, `--border-strong` off), 22 px white knob. Whole row is the button, `role="switch"`. |
| `PlanSummaryCard` | `--inverse`, radius 20, padding 18: three stats (`stat` + 13 px label), one-sentence summary (14/20), per-subject bars (8 px tall, track `#4547A6`, fill = subject colour dark variant). |
| `WorkloadBars` | Row per day: day label 32 px · 14 px bar on `--surface-2` (fill `#B9BAE6`, busiest day `--accent`) · hours right-aligned. One sentence naming busiest and lightest day below. |
| `TaskCard` | 24 px rounded-square checkbox (radius 8; done = `--accent` fill + white check) in a 44 px hit area · title 15/600 (done: muted + strikethrough) · meta: type badge (EXAM = `--ink` with `--surface` text, HOMEWORK = `--accent-soft`) + subject · date · due label right (13/600). Due ≤ 24 h: `--warn-bg`, `--warn-border`, label in `--warn-ink`. |
| `Notice` | Radius 12, padding 10/12, 13/18 text. Warning = `--warn-bg`/`--warn-ink`; info = `--surface-2` with bell icon. |
| `ProgressDots` | Setup steps: 4 bars 28×6 radius 3, done/current `--accent`, rest `--border`. |
| `PrimaryButton` | 56 tall, radius 16, `--accent`, 16/600 `--on-accent`. Sticky at the bottom of form screens (20 px sides, 24 px bottom). Secondary: 52 tall, 1.5 px `--ink` border, transparent. |
| `Toast` | `--ink` with `--surface` text, radius 14, 14 px text, bottom above nav, auto-hide 4 s, `role="status"`. Used for in-page reminders and undo. |

### 8.7 Screen notes

- **Setup:** progress dots + "Skip setup" link on top; step label in `--accent`; `display` title; Back (1 part) / Next (2 parts) sticky footer. Level defaults shown inside each option card.
- **Week:** order is AppBar → NextClassBanner → DayTabs (fixed), then a scrolling list: section heading with count ("4 classes · 1 study") → ClassCards → "FREE TIME" rows. FAB and BottomNav fixed.
- **Add:** SegmentedControl switches between the class form and generator form; the CTA text follows the mode ("Add to Thursday" / "Generate timetable"). Generator shows the replace-all warning notice.
- **Study plan:** summary card, unplaced warning notice (only if any), workload, "Change my answers" secondary button above the nav.
- **Plan questions:** one numbered section per question; each subject is a card with its colour dot, an exam pill (set = warn pill with date; unset = "+ Exam date" text button in `--accent`) and a 3-way ChoiceChips. Sticky "Build my plan" footer.
- **Deadlines:** title with "N still to do"; "Add" button opens a bottom sheet with the task form; info notice about 24 h / 1 h reminders under the list.

### 8.8 Tailwind setup (v4, CSS-first)

```css
/* app/globals.css */
@import "tailwindcss";

:root {
  --bg:#F2F2F5; --surface:#FFFFFF; --surface-2:#E7E7EE; --border:#E1E1E8; --border-strong:#B4B5C6;
  --ink:#191A3A; --muted:#5A5C78; --subtle:#7C7E96;
  --accent:#2E2F8F; --on-accent:#FFFFFF; --accent-soft:#E8E8F7; --accent-soft-ink:#2E2F8F;
  --inverse:#2E2F8F; --on-inverse:#FFFFFF; --on-inverse-muted:#CDCEF2; --highlight:#FF7A1A;
  --warn-bg:#FFF1E6; --warn-border:#FFC79E; --warn-ink:#B33F00;
}
[data-theme="dark"] {
  --bg:#101125; --surface:#191A33; --surface-2:#23244A; --border:#2D2E55; --border-strong:#4A4B78;
  --ink:#EDEDF7; --muted:#A9AAC8; --subtle:#7F80A3;
  --accent:#8F91FF; --on-accent:#101125; --accent-soft:#25265A; --accent-soft-ink:#C3C4FF;
  --inverse:#25265A; --on-inverse:#EDEDF7; --on-inverse-muted:#B9BAE6;
  --warn-bg:#33200F; --warn-border:#7A3D12; --warn-ink:#FFB27A;
}

@theme inline {
  --color-bg: var(--bg); --color-surface: var(--surface); --color-surface-2: var(--surface-2);
  --color-line: var(--border); --color-line-strong: var(--border-strong);
  --color-ink: var(--ink); --color-muted: var(--muted); --color-subtle: var(--subtle);
  --color-accent: var(--accent); --color-on-accent: var(--on-accent);
  --color-accent-soft: var(--accent-soft); --color-accent-soft-ink: var(--accent-soft-ink);
  --color-inverse: var(--inverse); --color-on-inverse: var(--on-inverse); --color-on-inverse-muted: var(--on-inverse-muted);
  --color-highlight: var(--highlight);
  --color-warn-bg: var(--warn-bg); --color-warn-line: var(--warn-border); --color-warn-ink: var(--warn-ink);
  --font-display: var(--font-bricolage), system-ui, sans-serif;
  --font-sans: var(--font-inter), system-ui, sans-serif;
  --radius-card: 16px; --radius-field: 14px; --radius-banner: 18px; --radius-hero: 20px;
}
```

Set `data-theme` on `<html>` from `profile.theme` (Settings offers light and dark; "system" means not chosen yet and is light, whatever the phone's look). Load fonts with `next/font/google` as CSS variables `--font-bricolage` and `--font-inter`.

---

## 9. Core algorithms (`packages/core`)

All pure functions. Inputs and outputs are plain objects. Deterministic (no `Math.random`, no `Date.now()` inside: pass `now`).

### 9.1 `generateTimetable(input: GeneratorInputs): { classes: Class[]; dropped: number }`

1. `slotsPerDay = floor((end − start + break) / (session + break))`. If < 1 → throw `DayTooShortError`.
2. Build sessions in rounds: round *r* contains one session of every subject whose `perWeek > r`. (Interleaves subjects.)
3. For each session, candidate days = selected days with a free slot. Prefer days without that subject, then days with the fewest sessions, then the earliest day.
4. No candidate → drop and count.
5. Within a day, place back to back from `dayStart`, separated by `break`.
6. Colours from the 8-colour palette, one per subject in input order.
7. Caller replaces **all** existing classes, including plan sessions.

### 9.2 `buildStudyPlan(classes, inputs, now): { sessions: Class[]; summary; unplaced[] }`

- Subjects = unique names of lessons: classes with `planId = null` that are neither study blocks nor commitments (§9.4).
- Weight = level (3/2/1) × 1.5 if exam within 14 days × 2 if within 7 days (use the higher multiplier only).
- Total sessions = `max(subjects, round(hours × 60 / sessionMinutes))`. Split by weight with the largest-remainder method; every subject gets ≥ 1.
- Candidate window 06:00–21:30 on Mon–Fri, plus Sat/Sun if `weekends`.
- Free gaps between classes, keeping a 10-minute buffer before and after each class, cut into slots of `sessionMinutes` separated by 10 minutes. Gaps are looked for in 06:00–21:30, or, when the student chose their own times (`freeTime`, "When can you study? → I'll choose": morning, afternoon or evening for each day), only inside those parts of the day; then every day with a part picked counts (weekends included) and the focus score is not used.
- Limits: ≤ 3 sessions on a weekday, ≤ 4 on a weekend day.
- Place sessions (highest-weight subject first, round robin) in the lowest-scoring slot:
  - +100 if outside the focus window (morning 06:00–12:00, afternoon 12:00–17:00, evening 17:00–21:30)
  - +12 per session already that day
  - +40 if the same subject is already studied that day
  - −15 if the subject has a class the day before
  - + `startMinutes / 10000` (tiny bias to earlier)
- Sessions that don't fit → `unplaced`.
- Output sessions named `"Study: <subject>"` in the subject's colour, with `planId`. Caller deletes the previous plan's sessions only.
- Summary: sessions, hours, top subjects, whether exams raised weights, how many didn't fit.

### 9.3 Others

- `freeTime(classesOfDay, { from: "08:00", to: "20:00", min: 30 })` → gaps.
- `studyBlock(gap, tasks, now)` → up to 60 min named `"Study: <nearest pending task title>"` or `"Study"`.
- `workload(classes)` → hours per day, busiest and lightest day.
- `nextClass(classes, nowLocal)` → next start within 7 days with label "Today at" / "Tomorrow at" / weekday.
- `weekAsText(classes)` → plain text for WhatsApp.
- `findOverlaps(classes, candidate)` → conflicting classes.

### 9.4 Other commitments

- A class with `kind: "commitment"` is weekly busy time that isn't school: work, chores, church, sport. Added in setup (optional step), in Add and from Settings, by photo (F1) or typed in.
- The study plan keeps clear of commitments with the same 10-minute buffer as classes. They are never study subjects, get no reminders, and don't count in "Next class" or the workload.
- They share one neutral colour. The generator and a class-timetable import replace lessons and plan sessions but keep commitments.

### 9.5 `sessionAdvice(session, classes, inputs, { now, timeZone }): { subject, method, split, reasons[] }`

Rule-based, free and offline; shown on each plan session (short form on the week's cards). First match wins:

| When | Method |
| --- | --- |
| Exam in ≤ 7 days | Past papers |
| Exam in ≤ 14 days | Spaced recall |
| The subject had a class the day before | Review yesterday's notes |
| Level "struggling" | Worked examples |
| Otherwise | Active recall |

- `split` (25-minute blocks with 5-minute breaks) for sessions of 60 minutes or more.
- Up to two reasons, in this order: exam date, day after class, best focus time, hardest subject, light day (≤ 2 h of lessons).

### 9.6 `buildExamPlan(input, ctx): { sessions; left[] }` (P1)

Rule-based; the AI only reads the topics. `packages/core/src/exam.ts`.

- **Work, in order:** *learn* each topic (size + level − 2 sessions, 1 to 4); *review* topics in groups of up to 3, once the next topic has been started; then *practice* on past papers (2, or 1 for fewer than 4 topics) alternating with *final* looks, weakest topics first. The last one is the day before the exam; nothing on the day itself.
- **Places:** the student's own weekly session for that subject first (the exam session takes its place on that date), then free slots as in §9.2, clear of classes, commitments, other study sessions and other exam plans. At most `perDay` a day.
- **Spread:** learning evenly over the days before the last week (or last third, if shorter); practice and finals in those last days.
- **Too little time:** give up, in this order, second sessions on a topic, reviews, extra finals, the second practice; then 2 and 3 topics share a session; then the last practice and final; then whole topics, best known first. Those are named to the student.
- **Again:** ticked sessions stay and what they covered isn't planned again; the rest is fitted in from now on.

---

## 10. Reminders

### 10.1 Rules (unchanged from v1)

- **Class:** fires when `0 < minutesUntilStart ≤ leadMinutes`, once per class per local day. Off when `leadMinutes = 0`.
- **Deadline 24 h:** a pending task due in (1 h, 24 h]. Once.
- **Deadline 1 h:** a pending task due in (0, 1 h]. Once.

### 10.2 Delivery

1. **Web Push (primary).** After the user enables reminders and signs in: request `Notification` permission → `pushManager.subscribe` with the VAPID public key → store the subscription in `push_subscriptions`.
2. **Reminder sender** (every minute: Appwrite schedule `* * * * *` on paid plans; on the free plan an outside timer such as cron-job.org calling the function with the header `x-cron-secret`). Built into the `billing` function (free plan: two functions); the app subscribes and unsubscribes through it (`action: "subscribe" | "unsubscribe"`), and it also sends "Your Plus ends tomorrow":
   - **Plan** (on the hour, when a device subscribes, and with `action: "plan"`, which the app sends after a sync that uploaded a class, deadline or profile change while reminders are on): for each user with a subscription, compute with `profile.timeZone` and the rules above (shared logic from `packages/core`) every reminder due in the next 125 minutes, each at the first minute it is due, leave out the ones already in `reminder_log`, and keep them in `reminder_queue` (one row per reminder; ids from user + tag; rows that no longer apply are deleted, unchanged ones are not rewritten).
   - **Send** (every minute): read only the `reminder_queue` rows with `sendAt` ≤ now (usually none: one database read). For each, insert into `reminder_log` first (the unique index prevents duplicates), then send with `web-push`, then delete the row. A row more than 15 minutes late is dropped unsent.
   - Why: the free plan allows 500,000 database reads a month. Reading every student's data every minute cost about 8,000 reads a day per student and used the month up in 13 days (Dec 2026).
   - On HTTP 404 or 410 from the push service, delete that subscription.
   - Payload: `{ title, body, url, tag }`, where `tag` = refId so repeats collapse.
3. **In-page fallback:** while the app is open, a 20-second timer shows a toast and a short beep (Web Audio) using the same rules, and checks `reminder_log` locally to avoid double alerts.
4. **Service worker** handles `push` (show notification) and `notificationclick` (focus or open `url`).

Note in Settings: on iPhone, reminders need the app added to the Home Screen.

---

## 11. AI features and plans

### 11.1 Strategy

1. **Core stays free forever:** timetable, generator, reminders, deadlines, the rule-based study plan (§9.2), sync. Nothing a student already relies on is ever locked.
2. **Free AI that delights, cheaply:** five small AI features (§11.2) that save time and make the app feel smart. They need a free account, which also grows sign-ups.
3. **Plus does the heavy thinking:** features that use the student's own material to plan and drill for exams (§11.3). Each free feature shows a real, personal glimpse of what Plus would do next.

### 11.2 Free AI ("taster") features

| # | Feature | What it does | Free allowance | Leads to |
| --- | --- | --- | --- | --- |
| F1 | **Snap your timetable** | Photo of a timetable (notice board, WhatsApp image) → classes with day, time, room. A file covering several classes asks which one is theirs. A PDF or Word file (.docx) works too: the app unpacks Word tables itself and sends them as text. On a computer the file can be dragged and dropped in. Shown for review before saving. | 3 snaps / month | Unlimited snaps (Plus) |
| F2 | **Quick add in plain words** | "Physics Tue and Thu 8–10 Amphi 500" or a pasted message ("Linked lists report due next Monday") → classes or a deadline. English and French. | 30 / month | — (keeps the app sticky) |
| F3 | **Why this plan?** | Explains the study plan in plain language, plus one practical tip. | Unlimited (cached per plan) | Adaptive re-planning (P2) |
| F4 | **Weekly recap** | Sunday paragraph: sessions done vs planned, deadlines met, focus for next week. | Weekly | Readiness tracking (P3) |
| F5 | **Quiz taster** | Photo or text of notes → 5-question quiz with explanations. Hard but fair: every question needs reasoning, none is plain recall, at the level of the profile; sets readiness for that topic. | 1 / week | Unlimited notes → quizzes, flashcards, summaries (P3) and the exam planner (P1) |

Why these: they are cheap (short text, or one image), they remove real friction (typing a timetable, copying deadlines from WhatsApp), and F3–F5 each end on a natural "next step" that only Plus can take.

### 11.3 Plus features

| # | Feature | What it does |
| --- | --- | --- |
| P1 | **Exam countdown planner** | Upload a syllabus or topic list (photo/PDF/text) + exam date → topics in order → revision sessions spread over the days left, with review rounds, fitted into free time using §9.2's slot scoring. Stored as an `ExamPlan`. |
| P2 | **Adaptive re-planning** | Missed or low-rated sessions are moved and the plan rebalanced; a one-line note says what changed. Runs nightly and on demand. |
| P3 | **Notes to practice, unlimited** | Notes → quiz, flashcards (spaced repetition) and a one-page summary. Readiness per topic feeds P1/P2: weak topics get more time. |
| P4 | **Session coach** | When a study block starts: a 45-minute agenda from that topic's notes, 5 questions, 2 weak points to fix; rate the session at the end. |
| P5 | **WhatsApp check-ins** (M8) | Reminder and "Did you finish? Reply DONE" via WhatsApp. Needs a WhatsApp Business provider; price it in before launch. |
| P6 | **No limits** | Unlimited snaps and quick adds. |

### 11.4 From free to Plus: how students are tempted (honestly)

- **Personal previews, not generic ads.** After F5, show: "Plus would schedule 2 reviews of *Integration by parts* before your exam on Thu 17 Dec" with the first 3 days of the real plan visible and the rest behind "Unlock with Plus". After F3, show which sessions P2 would move this week.
- **Trial at the moment of need.** Offer a **7-day Plus trial** once per account, when the student adds an exam within 30 days, or after their second quiz taster. No payment details needed.
- **Exam-season pass.** A 6-week pass promoted in the 6 weeks before GCE, Probatoire and BAC sessions (dates configurable).
- **Referral.** Each classmate who signs up and finishes setup gives the inviter 3 days of Plus (up to 30 days). Class rep mode (later) makes this spread through whole classes.
- **Visible, calm quotas.** "2 of 3 snaps left this month · resets 1 Jan". At zero: the reset date first, Plus second.
- **Rules:** no paywall on first launch; at most one upsell per day (logged in `upsells`); every upsell has a plain close button; after Plus ends, everything created stays readable and the timetable keeps working (P2 simply stops re-planning).

### 11.5 Prices and payment

| Product | Price (to validate with students) |
| --- | --- |
| Plus, 1 week | 700 XAF |
| Plus, 1 month | 2,000 XAF (4 weeks would be 2,800) |
| Exam pass, 6 weeks | 2,500 XAF |

- Payment by **MTN MoMo and Orange Money** through **Notch Pay** (Cameroonian aggregator: both networks, signed webhooks, sandbox with test numbers; 2.5 % per successful payment).
- Flow: `/plus` → choose product → enter phone number and network → `billing` (`start`) records the `Payment` and asks Notch Pay to send the approval prompt to the phone → the app calls `billing` (`check`) every 4 s; Notch Pay's webhook (HMAC-SHA256, `X-Notch-Signature`) also reaches `billing`. Either way the function reads the payment back from Notch Pay before it marks it paid and creates the `Entitlement` (id = payment id, so it happens once). A new purchase starts when the current Plus ends. After 3 min the app says it will be added when confirmed, and checks again on the next visit.
- No automatic renewal in v2 (Mobile Money push payments). Remind 2 days before expiry.
- Later: **school and parent licences** (`source: "school"`), bought in bulk.

### 11.6 How AI runs (`functions/ai-gateway`)

- **Only the server calls AI models.** The browser calls `ai-gateway` with `{ feature, input }`; no model keys in the web app.
- Steps for every call: check sign-in → check entitlement and quota (`ai_usage`) → check `ai_cache` (sha256 of normalised input) → call the model → **validate the JSON output with Zod** → on invalid output retry once, then return a friendly error and open the manual form pre-filled with whatever was parsed → increment usage → return.
- **How the answer gets back:** calls run as background executions (a foreground one stops at 30 s), and Appwrite doesn't keep their response. The app sends a `replyId`; the function leaves the answer in `ai_cache` row `r_<replyId>`, which only that student can read and delete. The app deletes it once read, and the function clears any older than an hour.
- **Providers are swappable.** `ai-gateway` talks to one internal interface (`complete({ model, system, input, images?, schema })`) with an adapter per provider; most providers offer an OpenAI-compatible endpoint, so one adapter covers several. Pick the provider per feature through env vars.
- **Models** are configuration, not code: each feature names a provider and a model through env vars (§15), so moving to Claude or another paid API later is a config change.

#### 11.6.1 Phase 1 pairing: Gemini + Groq (development and closed beta)

Until a paid API key is in place, the gateway runs on two free tiers, each doing what it is best at:

| Feature | Provider | Model class | Why |
| --- | --- | --- | --- |
| F1 Snap your timetable | **Gemini**; **Groq** for Word files | Fast multimodal ("Flash" class); larger open model | Reads photos and tables well, handles French. A Word file is text, so Groq reads it, with Gemini as fallback |
| F5 / P3 notes from a photo or PDF | **Gemini** | Small, fast multimodal ("Flash-Lite") | Only copies the text out; the quiz is then written from text like any other. 1–3 s, where the Flash model took 80 s or more |
| P1 syllabus → topics | **Gemini** for photos and PDFs; **Groq** for text and Word files | Small, fast multimodal ("Flash-Lite"); larger open model | Listing what a file names is close to copying it out: 4–7 s. The code drops topics a text doesn't mention |
| F2 Quick add | **Groq** | Small open model (8B–30B class) | Short text, near-instant replies |
| F3 Why this plan? | **Groq** | Larger open model | Short text, kept on the device per plan. The small model mixed up the facts and wrote poor French |
| F4 Weekly recap | **Groq** | Small open model | Short text, batch on Sundays |
| F5 / P3 quiz and flashcards from text | **Groq** (own variables, so it can move to Claude alone) | Larger open model | Better questions; text only. A second call, to the fast model (its own tokens-a-minute limit at Groq), solves the quiz blind and drops what it answers differently |
| P2 Re-planning note, P4 Coach | **Groq** | Larger open model | Text only |

Rules:
- **Fallback:** if Groq returns a rate-limit or server error, retry the same request once on Gemini (text works there too). If Gemini fails on an image, show the manual form; never send images to a text-only model.
- **Same contract for both:** every prompt asks for JSON and is validated by the same Zod schema, so either provider can serve any text feature.
- **Pick exact model IDs from each console** when you start (free models and limits change often) and put them in env vars; don't hard-code them.
- **Watch the free caps:** track requests per provider per day in `ai_usage`; when a provider reaches 80 % of its daily cap, route its text features to the other provider, and pause free AI for new requests at 95 %.
- **Data:** Gemini's free tier may use inputs to improve Google's products, and free-tier terms change. So: beta testers only, consent noted at sign-up, no names or contact details in prompts, and move to paid keys before public launch.

**Phase 2 (public launch):** switch the env vars to paid keys (for example Claude for the vision and reasoning features, keeping Groq or a paid tier for cheap fast text). No code change.

- **Grounding:** quizzes, flashcards, summaries and plans use only the student's own notes or syllabus. Prompts tell the model to say when material is missing rather than invent it. Every AI item has a "Report a mistake" action.
- **Language:** answer in the language of the input, or `profile.locale`.
- **Images:** downscaled in the browser to ≤ 1600 px JPEG before upload; PDFs ≤ 20 pages.
- **Prompt files** live in `functions/ai-gateway/prompts/*.md`, versioned, each with a Zod output schema and 3+ fixture tests (real anonymised timetable photos, WhatsApp messages, notes).

### 11.7 Quotas and cost guardrails

| Feature | Free | Plus |
| --- | --- | --- |
| F1 snap | 3 / month | 60 / month |
| F2 quick add | 30 / month | 300 / month |
| F3 why this plan | cached, unlimited | unlimited |
| F4 recap | 1 / week | 1 / week |
| F5 / P3 notes to practice | 1 / week | 10 / day |
| P1 exam planner | — | 10 / month |
| P4 coach | — | 6 / day |

- Hard daily cap per user across all features (fair-use, covers abuse).
- `AI_MONTHLY_BUDGET` kill switch: past 80 %, free AI pauses first with a kind message; Plus keeps working.
- Log model, tokens and cost per call (no content) to track **cost per active user**; target: free user ≈ 0, Plus user well under 25 % of their payment.

### 11.8 Safety and privacy

- AI features require a free account; at sign-up ask whether the student is under 18 and show a short notice for parents when they are.
- Store the least possible: delete uploaded images after 30 days, never send names or contact details to the model, no training on user data.
- Framing is "revise and practise", not "do my homework": no answering of pasted assignment questions.
- Clear labels on AI output ("Made from your notes · check before relying on it").

### 11.9 Metrics

Activation (timetable created), sign-up rate, taster usage per feature, upsell view → trial start, trial → paid, paid retention per product, weekly active studiers (≥ 1 session done), AI cost per active user.

---

## 12. Auth

- Optional. The app is fully usable signed out.
- Methods: Google OAuth, and a 6-digit code emailed from Preptablo's Gmail by the `billing` function (Appwrite's shared mail server often doesn't deliver; its own SMTP needs a paid plan). Phone OTP later.
- Signed-in state: Appwrite session; the client SDK only from the browser. No secrets in the web app.
- AI features and Plus need an account (anonymous use keeps all non-AI features).
- Server-side work (reminders, cleanup, AI, billing) runs in Appwrite Functions with an API key scoped to the `timetable` database.

---

## 13. Accessibility and UX

- All controls labelled; errors inline with `role="alert"`.
- Touch targets ≥ 44 px; visible focus ring.
- Colour never the only signal (time and name always shown as text).
- Text contrast ≥ 4.5:1 in both themes.
- No `alert()`/`confirm()`; destructive actions use a two-tap confirm.
- Layout works at 360 px width.
- Respect `prefers-reduced-motion`.

---

## 14. Performance budgets

- First load JS ≤ 170 KB gzipped on `/week`.
- LCP ≤ 2.5 s on a mid-range Android over 3G (Lighthouse mobile).
- Fully usable offline after first visit (app shell + Dexie data).

---

## 15. Environment

`apps/web/.env.local`

```
NEXT_PUBLIC_APPWRITE_ENDPOINT=https://<region>.cloud.appwrite.io/v1
NEXT_PUBLIC_APPWRITE_PROJECT_ID=
NEXT_PUBLIC_APPWRITE_DATABASE_ID=timetable
NEXT_PUBLIC_VAPID_PUBLIC_KEY=
NEXT_PUBLIC_APP_URL=http://localhost:3000
```

Function variables (`send-reminders`):

```
APPWRITE_API_KEY=            # scoped: databases.read/write
VAPID_PUBLIC_KEY=
VAPID_PRIVATE_KEY=
VAPID_SUBJECT=mailto:<you>
```

Generate VAPID keys once: `npx web-push generate-vapid-keys`.

Function variables (`ai-gateway`, `weekly-recap`):

```
# Phase 1 (Gemini + Groq, §11.6.1)
AI_PROVIDER_FAST=groq        # F2, F4
AI_PROVIDER_VISION=gemini    # F1, photo/PDF notes, P1
AI_PROVIDER_REASONING=groq   # F3, Word timetables, P2, P4; quizzes unless AI_PROVIDER_QUIZ is set
AI_PROVIDER_READ=gemini      # copies notes out of photos and PDFs; empty = vision
AI_PROVIDER_QUIZ=            # quizzes; empty = reasoning
AI_MODEL_READ=               # small, fast Gemini model ID
AI_MODEL_QUIZ=
AI_PROVIDER_FALLBACK=gemini  # used when the primary text provider is rate-limited
GROQ_API_KEY=
GEMINI_API_KEY=
AI_MODEL_FAST=               # small Groq model ID, from the Groq console
AI_MODEL_VISION=             # Gemini Flash-class model ID, from Google AI Studio
AI_MODEL_REASONING=          # larger Groq model ID
AI_MODEL_FALLBACK=           # Gemini model ID for text fallback
AI_PROVIDER_FILES_FALLBACK=  # photos/PDFs when the first model is overloaded: a provider that reads files
AI_MODEL_FILES_FALLBACK=     # its models, comma-separated; the first one that isn't the busy model is used
# Phase 2: set the providers to anthropic (or another paid API) and add its key
AI_MONTHLY_BUDGET=           # in USD
```

Function variables (`billing-webhook`):

```
PAYMENT_PROVIDER=
PAYMENT_API_KEY=
PAYMENT_WEBHOOK_SECRET=
```

---

## 16. Getting started

```bash
mkdir timetable && cd timetable
pnpm init
# pnpm-workspace.yaml → packages: ["apps/*", "packages/*", "functions/*"]
pnpm create next-app apps/web --ts --tailwind --app --eslint --src-dir=false --import-alias "@/*"
mkdir -p packages/core/src packages/core/test functions/{send-reminders,cleanup,ai-gateway/prompts,weekly-recap,billing-webhook}
pnpm add -w -D vitest typescript
pnpm --filter web add dexie dexie-react-hooks appwrite zod next-intl @serwist/next lucide-react
pnpm --filter web add -D serwist @playwright/test
npm i -g appwrite-cli && appwrite login && appwrite init project
```

---

## 17. Milestones

Each milestone ends deployed to Vercel with its acceptance checks passing.

### M1: Core + local app (no backend)
- `packages/core` with all §9 functions and tests.
- Dexie schema, repositories, all screens in §7 working offline. PWA installable.
- In-page reminders (toast + beep).
- **Done when:** v1 test checklist items 1–10 pass in Playwright at 360 px, and data survives reload and offline mode.

### M2: Accounts + sync
- Appwrite project from `appwrite.json`, Google + emailed code, sync queue (§5), merge on first sign-in.
- **Done when:** edits on phone appear on laptop within one sync; offline edits upload when back online; one user cannot read another's records (tested with two accounts).

### M3: Background reminders
- Push subscription, `send-reminders` function, `reminder_log` dedupe, service worker handlers, Settings toggle and "Test reminder".
- **Done when:** with the browser closed on Android Chrome, a class reminder arrives within 1 minute of the lead time, exactly once; the 24 h and 1 h deadline reminders each arrive once.

### M4: Editing + overlaps
- Edit class, overlap warning, delete undo (5-second snackbar).

### M5: French
- `fr.json`, language switch in Settings and setup, dates formatted per locale.

### M6: Free AI
- Tick a study session as done (per date, since sessions repeat weekly). F4 compares done with planned.
- `ai-gateway` with Gemini and Groq adapters (§11.6.1), fallback routing, quotas, cache and Zod validation; uploads bucket; F1–F5; quota display; "Report a mistake".
- **Done when:** a real timetable photo becomes correct classes in ≥ 8 of 10 fixture photos; quick add parses 20 fixture messages (EN and FR) correctly; quotas block at the limit and reset on time; free AI costs are logged per call.

### M7: Plus and payments
- Entitlements, `/plus`, 7-day trial, Mobile Money checkout and `billing-webhook`, referral codes, personal previews (§11.4), P1–P3, readiness per topic, spaced repetition.
- **Done when:** a sandbox payment creates the right entitlement within 1 minute; trial is offered once and only at its triggers; at most one upsell a day; downgrading keeps all data readable.

### M8: Coach and WhatsApp
- P4 session coach, P5 WhatsApp check-ins, exam-season pass promotion, weekly recap tuned with real usage.

### Later
- Share a timetable by read-only link; class rep mode; ICS and PDF export; school and parent licences; native client (Capacitor wrapper first, Flutter if demand justifies it, reusing the same Appwrite project).

---

## 18. Test checklist (carried from v1, extended)

1. First visit shows setup; finishing creates a timetable; reload keeps data and skips setup.
2. Skip setup, add a class; it shows on the right day and in "Next class".
3. Generator with 3 subjects and different counts: no subject repeats on a day unless needed; counts correct.
4. Generator with a day too short shows an error.
5. Class reminder at 5 minutes fires once and not again that day.
6. Deadline due in 50 minutes fires the 1 h reminder; due in 20 hours fires the 24 h reminder.
7. Study plan: struggling subject gets more sessions than a strong one; exam within 7 days raises its share; no session overlaps a class.
8. Weekends off → nothing on Saturday or Sunday.
9. "Change my answers" pre-fills and replaces only the old plan's sessions.
10. Light and dark both readable; layout works at 360 px.
11. (v2) Works offline after first load; changes made offline sync when back online.
12. (v2) Two accounts cannot see each other's data.
13. (v2) Push reminder arrives with the browser closed, exactly once.
14. (v2) Editing a class into an overlap shows the warning and still allows saving.
15. (AI) Snap: detected classes are shown for review and nothing is saved until confirmed.
16. (AI) Quick add: "Maths lundi et mercredi 8h–10h salle A12" creates two classes; a pasted message with a date creates one deadline.
17. (AI) Invalid model output retries once, then opens the manual form pre-filled.
18. (AI) Free quotas stop at the limit, show the reset date, and reset at the new period.
19. (Plus) Trial appears only after adding an exam within 30 days or a second quiz taster, and only once per account.
20. (Plus) After Plus expires, notes, quizzes and exam plans stay readable; timetable, reminders and the rule-based plan still work.
21. (Plus) Two upsells are never shown on the same day.