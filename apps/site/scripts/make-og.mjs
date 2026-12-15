// Makes the sharing images public/og-en.png and og-fr.png from the built page: pnpm build && pnpm og
// Draws them in a browser (Playwright; set PW_CHANNEL=chrome to use installed Chrome).
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const server = spawn(process.execPath, [here("serve.mjs"), "3099"]);
await new Promise((ok) => server.stdout.once("data", ok));
const browser = await chromium.launch({ channel: process.env.PW_CHANNEL || undefined });
try {
  for (const lang of ["en", "fr"]) {
    const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, locale: "en-GB", reducedMotion: "reduce" });
    await page.goto(`http://localhost:3099/${lang === "fr" ? "fr" : ""}`, { waitUntil: "networkidle" });
    await page.evaluate(async () => {
      await document.fonts.ready;
      const logo = document.querySelector("footer svg").cloneNode(true);
      logo.setAttribute("style", "width:320px;height:64px;margin-bottom:44px;display:block");
      document.querySelector(".hero h1").before(logo);
      for (const e of document.querySelectorAll("header, .hero ~ section, footer, .cta, .acts, .facts, .hero .lead, .ctl, .dl-cap")) e.style.display = "none";
      document.querySelector(".hero").style.cssText = "height:630px;padding:48px 72px;display:grid;align-items:center;overflow:hidden";
      document.querySelector(".hero .wrap").style.cssText = "width:100%;grid-template-columns:minmax(0,1.5fr) 330px";
      document.querySelector(".hero h1").style.fontSize = "64px";
    });
    await page.screenshot({ path: here(`../public/og-${lang}.png`) });
    await page.close();
  }
} finally {
  await browser.close();
  server.kill();
}
console.log("sharing images written to public/");
