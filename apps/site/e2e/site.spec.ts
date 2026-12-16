import { expect, test } from "@playwright/test";
import { en } from "../lib/en";
import { fr } from "../lib/fr";
import { samplePlan, type Level } from "../lib/samplePlan";

const APP = "https://preptable.appwrite.network";

for (const [path, t] of [["/", en], ["/fr", fr]] as const)
  for (const width of [360, 768, 1200, 1280])
    for (const colorScheme of ["light", "dark"] as const)
      test(`${path} at ${width} px, ${colorScheme}: fits, no errors, links to the app`, async ({ page }) => {
        const errors: string[] = [];
        page.on("pageerror", (e) => errors.push(e.message));
        page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
        await page.setViewportSize({ width, height: 800 });
        await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
        await page.goto(path);
        await page.evaluate(() => document.fonts.ready);
        await expect(page).toHaveTitle(t.meta.title);
        await expect(page.locator("html")).toHaveAttribute("lang", path === "/fr" ? "fr" : "en");
        expect(await page.evaluate(() => document.body.scrollWidth)).toBeLessThanOrEqual(width);
        // Nothing sticks out of the page, or of the phone's screens.
        const out = await page.evaluate(() =>
          [...document.querySelectorAll<HTMLElement>("main *, header *, footer *")]
            .filter((e) => !e.closest(".screen") && e.getClientRects().length && (e.getBoundingClientRect().right > innerWidth + 1 || e.getBoundingClientRect().left < -1))
            .map((e) => e.className || e.tagName),
        );
        expect(out).toEqual([]);
        for (const a of await page.locator("a.btn:not([href^='#'])").all()) await expect(a).toHaveAttribute("href", APP);
        // Buttons are big enough for a thumb.
        for (const b of await page.locator("a.btn, .chips button, .topics button, .seg button").all()) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(44);
        expect(errors).toEqual([]);
        await page.screenshot({ path: `test-results/shots/${path === "/fr" ? "fr" : "en"}_${width}_${colorScheme}.png`, fullPage: true });
      });

test("the language switch works, is remembered, and a French browser starts in French", async ({ page, browser }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Français" }).click();
  await expect(page).toHaveURL(/\/fr$/);
  await page.goto("/");
  await expect(page).toHaveURL(/\/fr$/);
  await page.getByRole("link", { name: "English" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Snap a photo");

  const french = await (await browser.newContext({ locale: "fr-FR" })).newPage();
  await french.goto("/");
  await expect(french).toHaveURL(/\/fr$/);
  await french.getByRole("link", { name: "English" }).click();
  await expect(french.getByRole("heading", { level: 1 })).toContainText("Snap a photo");
});

test("the hero demo plays, can be paused, and jumps to a step", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".cam .done")).toHaveClass(/in/, { timeout: 5000 });
  await page.getByRole("button", { name: "Quiz", exact: true }).click();
  await expect(page.locator(".qz .opt").nth(1)).toHaveClass(/ok/, { timeout: 6000 });
  await page.getByRole("button", { name: "Pause the demo" }).click();
  await expect(page.getByRole("button", { name: "Play the demo" })).toBeVisible();
  await expect(page.locator(".qz .res")).toBeVisible();
});

test("the exam planner demo follows the days, the levels and missed sessions", async ({ page }) => {
  await page.goto("/");
  const demo = page.locator(".demo");
  await expect(demo.getByText(/Exam · .+ · in 14 days/)).toBeVisible();
  await demo.getByRole("button", { name: "7", exact: true }).click();
  await expect(demo.getByText(/in 7 days/)).toBeVisible();
  await demo.getByRole("button", { name: /Algebra/ }).click();
  await expect(demo.getByRole("button", { name: /Algebra/ })).toContainText("OK");
  await demo.getByRole("button", { name: "Missed" }).first().click();
  await expect(demo.getByRole("button", { name: "Moved to next day" })).toBeVisible();
});

test("the sample plan always ends the day before the exam", () => {
  for (const days of [7, 14, 30])
    for (let i = 0; i < 3 ** 5; i++) {
      const levels = [0, 1, 2, 3, 4].map((k) => (Math.floor(i / 3 ** k) % 3) as Level);
      const plan = samplePlan(days, levels);
      expect(plan.at(-1)).toMatchObject({ kind: "last", day: days - 1 });
      expect(plan.every((s) => s.day >= 0 && s.day < days)).toBe(true);
    }
});

test.describe("without JavaScript", () => {
  test.use({ javaScriptEnabled: false });
  test("the text, the week screen and the button are there", async ({ page }) => {
    await page.goto("/fr");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByRole("link", { name: fr.try }).first()).toHaveAttribute("href", APP);
    await expect(page.locator(".sc.def")).toBeVisible();
  });
});

test("the navbar has the page's links: in a row on a computer, behind a menu button on a phone", async ({ page }) => {
  for (const [path, t] of [["/", en], ["/fr", fr]] as const) {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(path);
    const row = page.locator("header .links");
    await expect(row.getByRole("link")).toHaveText(t.footer.links.map(([, label]) => label));
    for (const [href] of t.footer.links) await expect(page.locator(`section${href}`)).toHaveCount(1);
    await expect(page.locator("header .menu")).toBeHidden();

    await page.setViewportSize({ width: 360, height: 780 });
    await expect(row).toBeHidden();
    const menu = page.locator("header .menu");
    await menu.locator("summary").click();
    // Nothing in the bar is squashed: the languages stay in their box, the button on one line.
    expect(await page.locator("header .sw").evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
    expect((await page.locator("header .btn").boundingBox())!.height).toBeLessThanOrEqual(45);
    await page.screenshot({ path: `test-results/shots/menu_${path === "/fr" ? "fr" : "en"}.png` });
    await menu.getByRole("link", { name: t.footer.links[4]![1], exact: true }).click();
    await expect(page).toHaveURL(/#price$/);
    await expect(menu.getByRole("link").first()).toBeHidden();
    await expect(page.locator("#price h2")).toBeInViewport();
    await menu.locator("summary").click();
    await page.keyboard.press("Escape");
    await expect(menu.getByRole("link").first()).toBeHidden();
  }
});

test("the footer lines up with the rest of the page", async ({ page }) => {
  for (const width of [360, 1280, 1920]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/");
    const [head, foot] = await Promise.all(["header .wrap", "footer .wrap"].map((s) => page.locator(s).boundingBox()));
    expect(foot!.x).toBeCloseTo(head!.x, 0);
    expect(foot!.width).toBeCloseTo(head!.width, 0);
    await page.locator("footer").screenshot({ path: `test-results/shots/footer_${width}.png` });
    await page.evaluate(() => scrollTo(0, 0));
    await page.screenshot({ path: `test-results/shots/top_${width}.png` });
  }
  await page.setViewportSize({ width: 1200, height: 500 });
  await page.goto("/fr");
  await page.screenshot({ path: "test-results/shots/top_fr_1200.png" });
});
