/**
 * Dates the code works out or checks itself. Models read words well but slip on weekday numbers and
 * calendar arithmetic (seen live: "mardi prochain" answered with a Monday), and a wrong exam date hurts.
 */
import { addDays } from "@timetable/core";

/** Models answer with these names, not numbers; the index is the app's day (0 = Monday). */
export const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"] as const;

/** 0 = Monday … 6 = Sunday. */
export const weekdayOf = (date: string): number => (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7;

/** A real calendar date: "2026-02-30" rolls over, so it doesn't survive the round trip. */
export function isDate(d: string): boolean {
  if (!/^\d{4}-\d\d-\d\d$/.test(d)) return false;
  const at = Date.parse(`${d}T00:00:00Z`);
  return !Number.isNaN(at) && new Date(at).toISOString().slice(0, 10) === d;
}

const WEEKDAYS = [
  /\b(?:mon(?:day)?|lun(?:di)?)\b/,
  /\b(?:tue(?:s(?:day)?)?|mar(?:di)?)\b/,
  /\b(?:wed(?:nesday)?|mer(?:credi)?)\b/,
  /\b(?:thu(?:rs?(?:day)?)?|jeu(?:di)?)\b/,
  /\b(?:fri(?:day)?|ven(?:dredi)?)\b/,
  /\b(?:sat(?:urday)?|sam(?:edi)?)\b/,
  /\b(?:sun(?:day)?|dim(?:anche)?)\b/,
];
/** Words that add nothing to "Friday" or "tomorrow". Anything else ("in two weeks", "15") makes a phrase too rich to redo here. */
const FILLER = /\b(?:due|on|by|before|for|this|next|coming|le|la|ce|cet|pour|avant|prochaine?|the)\b|[.,:;!?]/g;

/**
 * The date a phrase such as "vendredi prochain" stands for, checked against the model's answer.
 * `sure` is false when the two disagree: the student is asked to check.
 * `sent`: the text has its own sent date, so "tomorrow" doesn't count from today.
 */
export function checkDate(phrase: string, date: string, today: string, sent: boolean): { date: string; sure: boolean } {
  const p = phrase.toLowerCase();
  const rest = p.replace(FILLER, " ").replace(/\s+/g, " ").trim();

  if (!sent && /^(?:tomorrow|demain)$/.test(rest)) {
    const d = addDays(today, 1);
    return { date: d, sure: d === date };
  }

  const named = WEEKDAYS.flatMap((re, i) => (re.test(p) ? [i] : []));
  if (named.length !== 1) return { date, sure: named.length === 0 };
  const day = named[0]!;
  const simple = rest.replace(WEEKDAYS[day]!, "").trim() === "";
  if (!simple || sent) return { date, sure: weekdayOf(date) === day };

  // "Friday" said on a Friday can mean today; "next Friday" can't.
  if (date === today && weekdayOf(today) === day && !/\b(?:next|prochaine?)\b/.test(p)) return { date, sure: true };
  const d = addDays(today, (day - weekdayOf(today) + 7) % 7 || 7);
  return { date: d, sure: d === date };
}
