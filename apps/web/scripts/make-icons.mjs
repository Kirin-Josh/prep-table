// Makes every app icon from the logo, public/icons/preptablo-horizontal.svg: node scripts/make-icons.mjs
// Draws them in a browser (Playwright; set PW_CHANNEL=chrome to use installed Chrome).
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const icons = join(dirname(fileURLToPath(import.meta.url)), "..", "public", "icons");
const logo = readFileSync(join(icons, "preptablo-horizontal.svg"), "utf8");
const mark = /<path fill="#2E2F8F" d="([^"]+)"\/><circle cx="(\d+)" cy="(\d+)" r="(\d+)" fill="(#\w+)"\/>/.exec(logo);
if (!mark) throw new Error("The symbol wasn't found in preptablo-horizontal.svg");
const [, d, cx, cy, r, orange] = mark;

/** The symbol is 180 × 222 around (128, 129). `height` is its share of the icon's height. */
function svg({ height, radius = 0, tile = "#FFFFFF", ink = "#2E2F8F", dot = orange }) {
  const k = (height * 100) / 222;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">` +
    (tile ? `<rect width="100" height="100" rx="${radius}" fill="${tile}"/>` : "") +
    `<g transform="translate(50 50) scale(${k.toFixed(4)}) translate(-128 -129)"><path fill="${ink}" d="${d}"/><circle cx="${cx}" cy="${cy}" r="${r}" fill="${dot}"/></g></svg>\n`
  );
}

const rounded = svg({ height: 0.68, radius: 22 });
writeFileSync(join(icons, "preptablo-icon.svg"), rounded);

const files = [
  ["preptablo-192.png", 192, rounded],
  ["preptablo-512.png", 512, rounded],
  // Android cuts this to a circle or other shape: the symbol stays inside the middle 80 %.
  ["preptablo-maskable-512.png", 512, svg({ height: 0.56 })],
  ["preptablo-apple-180.png", 180, svg({ height: 0.64 })],
  // Android's status bar only uses the shape, in one colour.
  ["preptablo-badge-96.png", 96, svg({ height: 0.88, tile: null, ink: "#FFFFFF", dot: "#FFFFFF" })],
];

const browser = await chromium.launch({ channel: process.env.PW_CHANNEL || undefined });
const page = await browser.newPage();
for (const [name, size, source] of files) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<style>body{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${source}`);
  await page.screenshot({ path: join(icons, name), omitBackground: true });
}
await browser.close();
console.log("icons written to", icons);
