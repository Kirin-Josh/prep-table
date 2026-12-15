/** The sample plan in the exam planner demo. A simple stand-in for the app's real rules (packages/core/src/exam.ts). */
export type Kind = "learn" | "back" | "paper" | "last";
/** 0 = knows it, 1 = OK, 2 = hard. */
export type Level = 0 | 1 | 2;
export interface Session {
  kind: Kind;
  /** Index of the topic; null for past papers and the last look. */
  topic: number | null;
  minutes: number;
  /** Days from today. */
  day: number;
}

/** Sessions up to the day before the exam, in date order. */
export function samplePlan(days: number, levels: Level[]): Session[] {
  const list: Omit<Session, "day">[] = [];
  levels.forEach((level, topic) => {
    if (level > 0 || days >= 14) list.push({ kind: "learn", topic, minutes: 45 });
    if (level === 2 && days >= 14) list.push({ kind: "learn", topic, minutes: 45 });
  });
  levels.forEach((level, topic) => {
    if (level > 0 || days >= 14) list.push({ kind: "back", topic, minutes: 30 });
  });
  if (days >= 30) levels.forEach((level, topic) => level === 2 && list.push({ kind: "back", topic, minutes: 30 }));
  const papers = days >= 30 ? 4 : days >= 14 ? 2 : 1;
  for (let i = 0; i < papers; i++) list.push({ kind: "paper", topic: null, minutes: 90 });
  const free = days - 1;
  return [...list.map((s, i) => ({ ...s, day: Math.floor((i * free) / list.length) })), { kind: "last", topic: null, minutes: 45, day: days - 1 }];
}
