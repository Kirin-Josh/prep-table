/**
 * Try the AI on real input without deploying:
 *   pnpm try path/to/photo.jpg [classes|commitments] [en|fr]
 *   pnpm try path/to/word-file.txt   (the text the app takes out of a Word file)
 *   pnpm try quiz path/to/notes.txt [secondary|university]   (or a photo or PDF of notes)
 *   pnpm try topics path/to/syllabus.pdf [subject]   (or a photo or .txt)
 *   pnpm try plan [en|fr]                (explains a made-up study plan)
 *   pnpm try "Maths lundi et mercredi 8h-10h salle A12"
 * Uses the keys in functions/ai-gateway/.env and the same code as the deployed function. Nothing is stored here.
 */
import type { PlanFacts } from "@timetable/core";
import { existsSync, readFileSync } from "node:fs";
import { extname } from "node:path";
import { readConfig } from "./config";
import type { ExamTopicsResult } from "./features/examTopics";
import type { QuickAddResult } from "./features/quickAdd";
import type { QuizResult } from "./features/quiz";
import type { SnapEntry, SnapResult } from "./features/snap";
import type { WhyPlanResult } from "./features/whyPlan";
import { handle } from "./handler";
import { memoryStore } from "./store";

const TYPES: Record<string, string> = { ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp", ".pdf": "application/pdf", ".txt": "text/plain" };
const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const check = (e: { confidence: string }) => (e.confidence === "low" ? "  (check)" : "");
const slot = (e: SnapEntry) => console.log(`${DAYS[e.day]} ${e.start}-${e.end}  ${e.name}${e.room ? `  [${e.room}]` : ""}${check(e)}${e.group ? `  <${e.group}>` : ""}`);

const PLAN: PlanFacts = {
  focus: "evening",
  hoursPerWeek: 8,
  sessionMinutes: 60,
  weekends: false,
  inFocus: 7,
  afterLesson: 3,
  commitments: true,
  subjects: [
    { name: "Chemistry", sessions: 4, level: 3, exam: "2026-12-18", examSoon: true, days: [0, 1, 3] },
    { name: "Maths", sessions: 2, level: 3, exam: "", examSoon: false, days: [2, 4] },
    { name: "English", sessions: 1, level: 1, exam: "2027-01-22", examSoon: false, days: [2] },
  ],
  unplaced: ["Chemistry"],
};

async function main() {
  const asked = process.argv[2] === "quiz" ? "quiz" : process.argv[2] === "topics" ? "examTopics" : null;
  const [what, target = "classes", locale = "en"] = process.argv.slice(asked ? 3 : 2);
  const mediaType = what && TYPES[extname(what).toLowerCase()];
  if (!what || (mediaType && !existsSync(what))) {
    console.error(what ? `No such file: ${what}` : 'Usage: pnpm try <photo.jpg|png|webp|pdf> [classes|commitments] [en|fr]\n       pnpm try "Physics Tue and Thu 8-10 Amphi 500"');
    process.exitCode = 1;
    return;
  }

  const body = asked && mediaType
    ? { feature: asked, input: { ...(asked === "examTopics" ? { subject: process.argv[4] ?? "" } : { subject: "", level: process.argv[4] }), ...(mediaType === "text/plain" ? { text: readFileSync(what, "utf8") } : { mediaType, data: readFileSync(what).toString("base64") }) } }
    : what === "plan"
    ? { feature: "whyPlan", input: { facts: PLAN, locale: process.argv[3] } }
    : mediaType
    ? { feature: "snap", input: { target, locale, ...(mediaType === "text/plain" ? { text: readFileSync(what, "utf8") } : { mediaType, data: readFileSync(what).toString("base64") }) } }
    : { feature: "quickAdd", input: { text: what, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone, subjects: [] } };
  const a = await handle("local", body, {
    config: readConfig(process.env),
    store: memoryStore(),
    now: () => Date.now(),
    log: (m) => console.error(m),
    deadline: Date.now() + 110_000,
    wait: (ms) => new Promise((ok) => setTimeout(ok, ms)),
    plan: async () => "plus",
    adult: async () => true,
  });

  if (!("result" in a.body)) {
    console.log(a.status, JSON.stringify(a.body, null, 2));
    process.exitCode = 1;
    return;
  }
  const r = a.body.result as Partial<SnapResult & QuickAddResult & WhyPlanResult & QuizResult & ExamTopicsResult>;
  if (r.topics) console.log(`problem: ${r.problem}`);
  r.topics?.forEach((t, i) => console.log(`${i + 1}. (${t.size}) ${t.name}${t.covers ? `: ${t.covers}` : ""}`));
  if (r.questions) console.log(`${r.topic} (problem: ${r.problem})`);
  r.questions?.forEach((q, i) => console.log(`\n${i + 1}. [${q.kind}] ${q.q}\n${q.choices.map((c, j) => `   ${j === q.answer ? "*" : " "} ${c}`).join("\n")}\n   why: ${q.why}\n   from: "${q.source}"`));
  if (r.explanation) console.log(`${r.explanation}\n\nTip: ${r.tip}`);
  [...(r.entries ?? []), ...(r.classes ?? [])].forEach(slot);
  for (const x of r.deadlines ?? []) console.log(`${x.kind} due ${x.date} ${x.time || "(no time)"}  ${x.title}${x.subject ? `  [${x.subject}]` : ""}${check(x)}`);
  for (const w of r.warnings ?? []) console.log(`! ${w}`);
}

main();
