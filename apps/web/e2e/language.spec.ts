import { expect, test, type Page } from "@playwright/test";
import { generate, liveClasses, readStore, signIn, skipSetup, WED_0900 } from "./helpers";

const pick = async (page: Page, language: "English" | "Français") => {
  await page.getByRole("radio", { name: language }).click();
};

test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: WED_0900 });
});

test("29. language: switching in Settings changes the whole app, is kept, and works offline", async ({ page, context }) => {
  await skipSetup(page);
  await generate(page, "Maths, 3\nPhysics, 2");
  await expect(page).toHaveURL(/\/week$/);
  await page.goto("/plan/edit");
  await page.getByRole("button", { name: "Build my plan" }).click();
  await expect(page).toHaveURL(/\/plan$/);
  await expect(page.getByText(/Most time goes to/)).toBeVisible();
  const before = (await liveClasses(page)).map((c) => c.name).sort();

  await page.goto("/settings");
  await pick(page, "Français");
  await expect(page.getByRole("heading", { name: "Paramètres" })).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("lang", "fr");
  expect(await readStore(page, "profile")).toMatchObject([{ locale: "fr" }]);
  await page.screenshot({ path: "test-results/screens/fr_settings.png", fullPage: true });

  // A plan made in English reads in French; what is saved doesn't change.
  await page.goto("/plan");
  await expect(page.getByRole("heading", { name: "Plan de révision" })).toBeVisible();
  await expect(page.getByText(/Le plus de temps va à/)).toBeVisible();
  await expect(page.getByText(/Most time|sessions/)).toHaveCount(0);
  await page.screenshot({ path: "test-results/screens/fr_plan.png", fullPage: true });
  expect((await liveClasses(page)).map((c) => c.name).sort()).toEqual(before);

  await page.goto("/week");
  await expect(page.getByRole("heading", { name: "Mercredi · aujourd’hui" })).toBeVisible();
  await page.screenshot({ path: "test-results/screens/fr_week.png" });
  for (const day of await page.getByRole("tab").all()) {
    await day.click();
    await expect(page.getByText(/^Study/)).toHaveCount(0);
  }

  // Editing a study session without touching its name keeps it a study session.
  const session = (await liveClasses(page)).find((c) => c.planId)!;
  await page.goto(`/add?edit=${session.id}`);
  await expect(page.getByLabel("Matière")).toHaveValue(/^Révision/);
  await page.getByLabel(/^Salle/).fill("B1");
  await page.getByRole("button", { name: /^Enregistrer/ }).click();
  await expect(page).toHaveURL(/\/week/);
  expect((await liveClasses(page)).find((c) => c.id === session.id)!.name).toBe(session.name);

  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await context.setOffline(true);
  await page.goto("/deadlines");
  await expect(page.getByRole("heading", { name: "Échéances" })).toBeVisible();
  await expect(page.getByText(/Tu es hors ligne/)).toBeVisible();
  await page.goto("/settings");
  await pick(page, "English");
  await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
  await context.setOffline(false);
});

test("30. language: can be chosen at the first step of setup, without losing what was typed", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel(/Your name/).fill("Amina");
  await pick(page, "Français");
  await expect(page.getByRole("heading", { name: "Créons ta semaine" })).toBeVisible();
  await expect(page.getByLabel(/Ton nom/)).toHaveValue("Amina");
  await page.screenshot({ path: "test-results/screens/fr_setup.png", fullPage: true });
});

test.describe("French browser", () => {
  test.use({ locale: "fr-FR" });

  test("31. language: a French browser starts in French, and every screen fits 360 px", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Créons ta semaine" })).toBeVisible();
    await page.getByRole("button", { name: "Passer" }).click();
    await expect(page.getByRole("heading", { name: "Ma semaine" })).toBeVisible();
    await signIn(page);
    for (const route of ["/week", "/plan", "/plan/edit", "/exam", "/exam/new", "/deadlines", "/notes", "/profile", "/settings", "/add", "/add?tab=generate", "/add?tab=import&target=classes"]) {
      await page.goto(route);
      await expect(page.locator("html")).not.toHaveAttribute("data-language-wait");
      await expect(page.locator("main, h1").first()).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth), route).toBeLessThanOrEqual(360);
      await page.screenshot({ path: `test-results/screens/fr_all${route.replace(/\W+/g, "_")}.png` });
    }
  });
});

test("35. the start-up scripts set theme and language before the app loads, without errors", async ({ browser }) => {
  // No app code: only what is written in the page itself runs.
  const context = await browser.newContext({ locale: "fr-FR", colorScheme: "dark", serviceWorkers: "block" });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route(/\/_next\/static\/.*\.js/, (route) => route.fulfill({ contentType: "text/javascript", body: "" }));
  await page.goto("/week");
  // Light by default, even on a phone set to dark.
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await expect(page.locator("html")).toHaveAttribute("lang", "fr");
  await expect(page.locator("html")).toHaveAttribute("data-language-wait", "");
  expect(errors).toEqual([]);
  await context.close();
});

test("36. the logo greets new students in both themes, and every icon the app names exists", async ({ page, request }) => {
  for (const colorScheme of ["light", "dark"] as const) {
    await page.addInitScript((t) => localStorage.setItem("theme", t), colorScheme);
    await page.goto("/setup");
    await expect(page.getByRole("img", { name: "Preptable" })).toBeVisible();
    await page.screenshot({ path: `test-results/screens/logo_${colorScheme}.png` });
  }
  const manifest = await (await request.get("/manifest.webmanifest")).json();
  const linked = await page.locator('link[rel="icon"], link[rel="apple-touch-icon"]').evaluateAll((l) => l.map((x) => x.getAttribute("href")!));
  const icons = [...manifest.icons, ...manifest.shortcuts.flatMap((s: { icons: object[] }) => s.icons)].map((i: { src: string }) => i.src);
  expect(linked.length).toBeGreaterThanOrEqual(2);
  expect(manifest.short_name).toBe("Preptable");
  await expect(page).toHaveTitle(/Preptable/);
  for (const src of new Set([...icons, ...linked, "/icons/preptable-badge-96.png"])) {
    const r = await request.get(src);
    expect(r.status(), src).toBe(200);
    expect(r.headers()["content-type"], src).toContain("image/");
  }
});

test("the theme is light or dark: it starts light, even on a dark phone, then stays until the student changes it", async ({ page }) => {
  const html = page.locator("html");
  await page.emulateMedia({ colorScheme: "dark" });
  await skipSetup(page);
  await page.goto("/settings");
  const theme = page.getByRole("radiogroup", { name: "Theme" });
  await expect(theme.getByRole("radio")).toHaveCount(2);
  await expect(theme.getByRole("radio", { name: "Light" })).toBeChecked();
  await expect(html).toHaveAttribute("data-theme", "light");

  await theme.getByText("Dark").click();
  await expect(html).toHaveAttribute("data-theme", "dark");
  await page.emulateMedia({ colorScheme: "light" });
  await page.reload();
  await expect(theme.getByRole("radio", { name: "Dark" })).toBeChecked();
  await expect(html).toHaveAttribute("data-theme", "dark");

  await theme.getByText("Light").click();
  await expect(html).toHaveAttribute("data-theme", "light");
  await page.emulateMedia({ colorScheme: "dark" });
  await page.reload();
  await expect(theme.getByRole("radio", { name: "Light" })).toBeChecked();
  await expect(html).toHaveAttribute("data-theme", "light");
});
