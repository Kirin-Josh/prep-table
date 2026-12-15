/**
 * P1 Exam countdown planner (§9.6): topics + an exam date → dated revision sessions in the free time left.
 * The AI only reads the topics out of a syllabus; everything here is rules, so it works offline.
 */
import { subjectOfSession } from "./advice";
import { candidateSlots, FOCUS_WINDOWS, PLAN_WINDOW } from "./planner";
import type { Class, Comfort, Focus, PlanInputs } from "./schemas";
import { addDays, daysBetween, localNow, toHHMM, toMinutes, type Day } from "./time";

export const MAX_TOPICS = 30;

export interface ExamTopic {
  id: string;
  name: string;
  /** What it includes, in a line; may be "". */
  covers: string;
  /** How much there is to learn: 1 small · 2 normal · 3 big. */
  size: 1 | 2 | 3;
  /** 1 confident · 2 a bit shaky · 3 new or hard. */
  level: Comfort;
}

/**
 * learn = first work on a topic; review = a short look back some days later; practice = past papers on
 * everything; final = the last look before the exam, weakest topics first.
 */
export type ExamSessionKind = "learn" | "review" | "practice" | "final";

export interface ExamSession {
  id: string;
  kind: ExamSessionKind;
  /** Empty for practice: it covers everything. */
  topicIds: string[];
  /** "YYYY-MM-DD" in the student's zone. */
  date: string;
  start: string;
  end: string;
  done: boolean;
}

export interface ExamSettings {
  focus: Focus;
  weekends: boolean;
  sessionMinutes: PlanInputs["sessionMinutes"];
  /** Most sessions for this exam in one day. */
  perDay: 1 | 2 | 3;
}

/** A dated time that is taken, e.g. by the plan for another exam. */
export type Taken = Pick<ExamSession, "date" | "start" | "end">;

export interface ExamPlanInput {
  subject: string;
  /** The exam's date; nothing is planned on the day itself. */
  examDate: string;
  topics: ExamTopic[];
  settings: ExamSettings;
  classes: Class[];
  taken: Taken[];
  /** Sessions already ticked: kept as they are, and what they covered isn't planned again. */
  done: ExamSession[];
}

export interface ExamPlanResult {
  /** Done and new sessions, by date and time. */
  sessions: ExamSession[];
  /** Topics that found no time, best known first. */
  left: string[];
}

/** Time to get ready for a session planned today. */
const SOON = 15;
/** A topic looked at with others still needs some minutes of its own. */
const MAX_TOGETHER = 3;
const MAX_FINALS = 4;
/** The practice and final sessions stay this close to the exam. */
const FINAL_DAYS = 7;

const dayOf = (date: string): Day => ((new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7) as Day;
const sameSubject = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
export const byTime = (a: Taken, b: Taken) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start);
/** Groups of at most `n`, in order and as even as possible: four topics make 2 + 2, not 3 + 1. */
function chunks<T>(list: T[], n: number): T[][] {
  const groups = Math.ceil(list.length / n);
  return Array.from({ length: groups }, (_, i) => list.slice(Math.round((i * list.length) / groups), Math.round(((i + 1) * list.length) / groups)));
}

/** The weekly study-plan session for this subject: the exam plan uses its place instead of adding to it. */
const ownWeekly = (c: Class, subject: string) => c.deletedAt === null && c.planId !== null && sameSubject(subjectOfSession(c.name), subject);

interface Slot {
  start: number;
  end: number;
  score: number;
}

const overlap = (a: { start: number; end: number }, b: { start: number; end: number }, gap = 0) => a.start < b.end + gap && a.end + gap > b.start;

/** Best places for this exam's sessions on one date, at most `perDay`. */
function placesOn(date: string, p: ExamPlanInput, from: number): Slot[] {
  const day = dayOf(date);
  const { focus, sessionMinutes, weekends, perDay } = p.settings;
  if (day >= 5 && !weekends) return [];
  const [fs, fe] = FOCUS_WINDOWS[focus];
  const live = p.classes.filter((c) => c.deletedAt === null && c.day === day);
  // For finding free time, sessions of the weekly plan are as busy as lessons.
  const free = candidateSlots(live.map((c) => ({ ...c, planId: null })), [day], sessionMinutes);
  const own = live.filter((c) => ownWeekly(c, p.subject)).map((c) => ({ start: toMinutes(c.start), end: toMinutes(c.end), own: true }));
  const taken = [...p.taken, ...p.done].filter((t) => t.date === date).map((t) => ({ start: toMinutes(t.start), end: toMinutes(t.end) }));
  const options = [...own, ...free.map((s) => ({ start: s.start, end: s.end, own: false }))]
    .filter((s) => s.start >= from && s.end <= PLAN_WINDOW.to && !taken.some((t) => overlap(s, t)))
    .map((s) => ({ start: s.start, end: s.end, score: (s.own ? -100 : s.start < fs || s.end > fe ? 100 : 0) + s.start / 10000 }))
    .sort((a, b) => a.score - b.score);
  const room = perDay - p.done.filter((d) => d.date === date).length;
  const out: Slot[] = [];
  for (const s of options) {
    if (out.length >= room) break;
    if (!out.some((o) => overlap(o, s))) out.push(s);
  }
  return out.sort((a, b) => a.start - b.start);
}

type Item = Pick<ExamSession, "kind" | "topicIds">;

/** What to do, in order, in at most `room` sessions: extras go first, then topics share a session, then the best known drop out. */
function workFor(p: ExamPlanInput, room: number): { work: Item[]; last: Item[]; left: string[] } {
  const learnt = (id: string) => p.done.filter((s) => s.kind === "learn" && s.topicIds.includes(id)).length;
  const count = p.topics.map((t) => Math.max(0, Math.min(4, Math.max(1, t.size + t.level - 2)) - learnt(t.id)));
  const least = p.topics.map((t) => (learnt(t.id) ? 0 : 1));
  const reviewed = (ids: string[]) => p.done.some((s) => s.kind === "review" && ids.every((id) => s.topicIds.includes(id)));

  let reviews = chunks(p.topics.map((t) => t.id), MAX_TOGETHER).filter((g) => !reviewed(g));
  let practice = Math.max(0, (p.topics.length >= 4 ? 2 : 1) - p.done.filter((s) => s.kind === "practice").length);
  const weakest = [...p.topics].sort((a, b) => b.level - a.level || b.size - a.size).map((t) => t.id);
  let finals = chunks(weakest, Math.max(MAX_TOGETHER, Math.ceil(weakest.length / MAX_FINALS)));
  let together = 1;

  const toLearn = () => p.topics.filter((_, i) => count[i]! > 0).map((t) => t.id);
  const learnSessions = () => (together === 1 ? count.reduce((a, b) => a + b, 0) : Math.ceil(toLearn().length / together));
  const total = () => learnSessions() + reviews.length + practice + finals.length;
  const left: string[] = [];

  while (total() > room) {
    const spare = p.topics.map((t, i) => ({ t, i })).filter(({ i }) => count[i]! > least[i]!);
    if (spare.length) {
      // The topic with most sessions gives one up; of those, the best known, then the last.
      const { i } = spare.reduce((a, b) => (count[b.i]! > count[a.i]! || (count[b.i] === count[a.i] && b.t.level <= a.t.level) ? b : a));
      count[i]!--;
    } else if (reviews.length) reviews = reviews.slice(0, -1);
    else if (finals.length > 1) finals = [weakest.slice(0, MAX_TOGETHER)];
    else if (practice > 1) practice = 1;
    else if (together < MAX_TOGETHER && toLearn().length > 1) together++;
    else if (practice) practice = 0;
    else if (finals.length && toLearn().length) finals = [];
    else {
      const ids = toLearn();
      const out = [...p.topics].reverse().filter((t) => ids.includes(t.id)).sort((a, b) => a.level - b.level)[0];
      if (!out) {
        finals = [];
        break;
      }
      count[p.topics.indexOf(out)] = 0;
      left.push(out.id);
    }
  }

  const learn: Item[] =
    together === 1
      ? p.topics.flatMap((t, i) => Array.from({ length: count[i]! }, () => ({ kind: "learn" as const, topicIds: [t.id] })))
      : chunks(toLearn(), together).map((topicIds) => ({ kind: "learn", topicIds }));

  // A group is looked at again once the topic after it has been started, so there is something to remember.
  const work: Item[] = [];
  let waiting = reviews;
  const stillToLearn = (at: number) => new Set(learn.slice(at).flatMap((x) => x.topicIds));
  learn.forEach((item, i) => {
    const ready = waiting.filter((g) => !g.some((id) => stillToLearn(i).has(id)));
    waiting = waiting.filter((g) => !ready.includes(g));
    work.push(item, ...ready.map((topicIds) => ({ kind: "review" as const, topicIds })));
  });
  work.push(...waiting.map((topicIds) => ({ kind: "review" as const, topicIds })));

  const last: Item[] = [];
  for (let i = 0; i < Math.max(practice, finals.length); i++) {
    if (i < practice) last.push({ kind: "practice", topicIds: [] });
    if (i < finals.length) last.push({ kind: "final", topicIds: finals[i]! });
  }
  return { work, last, left };
}

export function buildExamPlan(p: ExamPlanInput, ctx: { now: number; timeZone: string; newId: () => string }): ExamPlanResult {
  const here = localNow(ctx.now, ctx.timeZone);
  const days = Array.from({ length: Math.max(0, daysBetween(here.date, p.examDate)) }, (_, i) => {
    const date = addDays(here.date, i);
    return { date, places: placesOn(date, p, i === 0 ? here.minutes + SOON : 0) };
  });
  /** Places from day i to the exam. */
  const roomFrom = days.map((_, i) => days.slice(i).reduce((n, d) => n + d.places.length, 0));
  const { work, last, left } = workFor(p, roomFrom[0] ?? 0);

  // Learning is spread over the time before the last days; practice and the last look fill those, up to the day before.
  const lastDays = last.length ? Math.max(1, Math.min(FINAL_DAYS, Math.ceil(days.length / 3))) : 0;
  const items = [
    ...work.map((x, i) => ({ ...x, aim: Math.floor((i * (days.length - lastDays)) / work.length) })),
    ...last.map((x, i) => ({ ...x, aim: days.length - 1 - Math.floor(((last.length - 1 - i) * lastDays) / last.length) })),
  ];

  const sessions: ExamSession[] = [];
  let at = 0;
  items.forEach((item, i) => {
    // Not so late that what follows no longer fits; then on to a day with a place.
    const rest = items.length - i;
    let latest = at;
    while (latest + 1 < days.length && roomFrom[latest + 1]! >= rest) latest++;
    const goal = Math.max(at, Math.min(item.aim, latest));
    at = goal;
    while (at < days.length && days[at]!.places.length === 0) at++;
    const place = days[at]!.places.shift()!;
    for (let j = 0; j <= at; j++) roomFrom[j]!--;
    sessions.push({ id: ctx.newId(), kind: item.kind, topicIds: item.topicIds, date: days[at]!.date, start: toHHMM(place.start), end: toHHMM(place.end), done: false });
  });

  return { sessions: [...p.done, ...sessions].sort(byTime), left };
}

/** Sessions no longer possible as planned: gone by without a tick, or now on top of something else. */
export function examTrouble(
  plan: { subject: string; sessions: ExamSession[] },
  classes: Class[],
  taken: Taken[],
  ctx: { now: number; timeZone: string },
): { missed: number; clashes: number } {
  const here = localNow(ctx.now, ctx.timeZone);
  let missed = 0;
  let clashes = 0;
  for (const s of plan.sessions) {
    if (s.done) continue;
    const span = { start: toMinutes(s.start), end: toMinutes(s.end) };
    if (s.date < here.date || (s.date === here.date && span.end <= here.minutes)) {
      missed++;
      continue;
    }
    const day = dayOf(s.date);
    const busy =
      classes.some((c) => c.deletedAt === null && c.day === day && !ownWeekly(c, plan.subject) && overlap(span, { start: toMinutes(c.start), end: toMinutes(c.end) })) ||
      taken.some((t) => t.date === s.date && overlap(span, { start: toMinutes(t.start), end: toMinutes(t.end) }));
    if (busy) clashes++;
  }
  return { missed, clashes };
}

/** Weekly sessions of the same subject that a dated exam session takes the place of on that date. */
export const replacedBy = (c: Class, subject: string, s: Taken): boolean =>
  ownWeekly(c, subject) && c.day === dayOf(s.date) && overlap({ start: toMinutes(s.start), end: toMinutes(s.end) }, { start: toMinutes(c.start), end: toMinutes(c.end) });
