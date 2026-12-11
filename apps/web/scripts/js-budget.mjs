// Sums gzipped size of the JS a page loads on first visit: node scripts/js-budget.mjs http://localhost:3000/week
import { gzipSync } from "node:zlib";
const url = process.argv[2] ?? "http://localhost:3000/week";
const budget = Number(process.argv[3] ?? 170);
for (let i = 0; i < 30; i++) {
  try { await fetch(url); break; } catch { await new Promise((r) => setTimeout(r, 1000)); }
}
const html = await (await fetch(url)).text();
const srcs = [...new Set([...html.matchAll(/<script([^>]+)>/g)].filter((m) => !/nomodule/i.test(m[1])).map((m) => /src="([^"]+\.js[^"]*)"/.exec(m[1])?.[1]).filter(Boolean))];
let total = 0;
for (const s of srcs) {
  const buf = Buffer.from(await (await fetch(new URL(s, url))).arrayBuffer());
  const gz = gzipSync(buf, { level: 9 }).length;
  total += gz;
  console.log(`${(gz / 1024).toFixed(1).padStart(7)} KB  ${s}`);
}
const kb = total / 1024;
console.log(`${kb.toFixed(1).padStart(7)} KB  total gzipped (budget ${budget} KB)`);
process.exit(kb <= budget ? 0 : 1);
