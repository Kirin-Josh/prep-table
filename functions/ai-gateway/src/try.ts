/**
 * Try the AI on real input without deploying:
 *   pnpm try path/to/photo.jpg [classes|commitments] [en|fr]
 *   pnpm try path/to/word-file.txt   (the text the app takes out of a Word file)
 *   pnpm try "Maths lundi et mercredi 8h-10h salle A12"
 * Uses the keys in functions/ai-gateway/.env and the same code as the deployed function. Nothing is stored here.
 */
import { existsSync, readFileSync } from "node:fs";
import { extname } from "node:path";
import { readConfig } from "./config";
import type { QuickAddResult } from "./features/quickAdd";
import type { SnapEntry, SnapResult } from "./features/snap";
import { handle } from "./handler";
import { memoryStore } from "./store";

const TYPES: Record<string, string> = { ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp", ".pdf": "application/pdf", ".txt": "text/plain" };
const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const check = (e: { confidence: string }) => (e.confidence === "low" ? "  (check)" : "");
const slot = (e: SnapEntry) => console.log(`${DAYS[e.day]} ${e.start}-${e.end}  ${e.name}${e.room ? `  [${e.room}]` : ""}${check(e)}${e.group ? `  <${e.group}>` : ""}`);

async function main() {
  const [what, target = "classes", locale = "en"] = process.argv.slice(2);
  const mediaType = what && TYPES[extname(what).toLowerCase()];
  if (!what || (mediaType && !existsSync(what))) {
    console.error(what ? `No such file: ${what}` : 'Usage: pnpm try <photo.jpg|png|webp|pdf> [classes|commitments] [en|fr]\n       pnpm try "Physics Tue and Thu 8-10 Amphi 500"');
    process.exitCode = 1;
    return;
  }

  const body = mediaType
    ? { feature: "snap", input: { target, locale, ...(mediaType === "text/plain" ? { text: readFileSync(what, "utf8") } : { mediaType, data: readFileSync(what).toString("base64") }) } }
    : { feature: "quickAdd", input: { text: what, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone, subjects: [] } };
  const a = await handle("local", body, {
    config: readConfig(process.env),
    store: memoryStore(),
    now: () => Date.now(),
    log: (m) => console.error(m),
    deadline: Date.now() + 110_000,
    wait: (ms) => new Promise((ok) => setTimeout(ok, ms)),
    plan: async () => "free",
  });

  if (!("result" in a.body)) {
    console.log(a.status, JSON.stringify(a.body, null, 2));
    process.exitCode = 1;
    return;
  }
  const r = a.body.result as Partial<SnapResult & QuickAddResult>;
  [...(r.entries ?? []), ...(r.classes ?? [])].forEach(slot);
  for (const x of r.deadlines ?? []) console.log(`${x.kind} due ${x.date} ${x.time || "(no time)"}  ${x.title}${x.subject ? `  [${x.subject}]` : ""}${check(x)}`);
  for (const w of r.warnings ?? []) console.log(`! ${w}`);
}

main();
