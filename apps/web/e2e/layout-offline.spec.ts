import { expect, test } from "@playwright/test";
import { generate, liveClasses, skipSetup, WED_0900 } from "./helpers";

const ROUTES = ["/week", "/add", "/plan", "/plan/edit", "/exam", "/exam/new", "/deadlines", "/settings", "/profile", "/notes", "/setup", "/plus"];

for (const scheme of ["light", "dark"] as const) {
  test(`10. ${scheme}: every screen fits 360 px without sideways scrolling`, async ({ page }) => {
    await page.clock.install({ time: WED_0900 });
    await skipSetup(page);
    // Light is the default; dark only when chosen in Settings.
    if (scheme === "dark") {
      await page.goto("/settings");
      await page.getByRole("radiogroup", { name: "Theme" }).getByText("Dark").click();
    }
    await generate(page, "Mathematics, 3\nPhysics and Chemistry, 3\nEnglish, 2");
    await expect(page).toHaveURL(/\/week$/);
    for (const route of ROUTES) {
      await page.goto(route);
      await expect(page.locator("main")).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe(scheme);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow, `${route} overflows by ${overflow}px`).toBeLessThanOrEqual(0);
      await page.screenshot({ path: `test-results/screens/${scheme}${route.replaceAll("/", "_")}.png`, fullPage: true });
    }
    // The new-deadline bottom sheet: a modal dialog that fits the screen and closes with Escape.
    await page.goto("/deadlines");
    await page.getByRole("button", { name: "Add", exact: true }).click();
    const sheet = page.getByRole("dialog", { name: "New deadline" });
    await expect(sheet).toBeVisible();
    await expect(page.getByLabel("What’s due?")).toBeFocused();
    const box = (await sheet.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(360);
    await page.screenshot({ path: `test-results/screens/${scheme}_deadlines_sheet.png` });
    await page.keyboard.press("Escape");
    await expect(sheet).toBeHidden();
  });
}

test("11. works offline after the first load and keeps changes made offline", async ({ page, context }) => {
  await skipSetup(page);
  await generate(page, "Maths, 2");
  await expect(page).toHaveURL(/\/week$/);
  // Wait for the service worker to finish precaching the app shell.
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    // The page must be controlled (clientsClaim) before going offline.
    for (let i = 0; i < 50 && !navigator.serviceWorker.controller; i++) await new Promise((r) => setTimeout(r, 200));
    if (!navigator.serviceWorker.controller) throw new Error("service worker never took control");
    for (let i = 0; i < 50; i++) {
      const keys = await caches.keys();
      for (const k of keys) {
        const reqs = await (await caches.open(k)).keys();
        if (reqs.some((r) => new URL(r.url).pathname === "/deadlines")) return;
      }
      await new Promise((r) => setTimeout(r, 200));
    }
    throw new Error("precache did not finish");
  });

  await context.setOffline(true);
  // Move around the way a student would: the tab bar.
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Deadlines" }).click();
  await expect(page).toHaveURL(/\/deadlines$/);
  await expect(page.getByRole("heading", { name: "Deadlines" })).toBeVisible();
  await expect(page.getByText(/You’re offline/)).toBeVisible();
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await page.getByLabel("What’s due?").fill("Offline essay");
  await page.getByRole("button", { name: "Add deadline" }).click();

  await page.reload();
  await expect(page.getByText("Offline essay", { exact: true })).toBeVisible();
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Week" }).click();
  await expect(page.getByRole("heading", { name: "My timetable" })).toBeVisible();
  expect(await liveClasses(page)).toHaveLength(2);
  // A screen never opened online, typed as a URL, still opens from the precache.
  await page.goto("/settings");
  await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
  await context.setOffline(false);
});

test("12. accounts: optional; Profile offers sign-in (or says it isn't set up), and a bad link explains itself", async ({ page }) => {
  await skipSetup(page);
  await page.goto("/profile");
  const account = page.locator("section", { has: page.getByRole("heading", { name: "Account" }) });
  // Built with an Appwrite project (.env.local): sign-in options. Without one: a plain note.
  await expect(account.getByRole("button", { name: "Continue with Google" }).or(account.getByText("Sign-in isn’t set up for this copy of the app."))).toBeVisible();
  if (await account.getByRole("button", { name: "Continue with Google" }).isVisible()) {
    await account.getByRole("button", { name: "Email me a sign-in code" }).click();
    await expect(account.getByRole("alert").filter({ hasText: "Enter an email address like name@example.com." })).toBeVisible();
  }

  await page.goto("/auth/callback");
  await expect(page.getByRole("heading", { name: "Couldn’t sign you in" })).toBeVisible();
  await expect(page.getByRole("alert").filter({ hasText: /expired or was already used/ })).toBeVisible();
  await page.getByRole("link", { name: "Back to my profile" }).click();
  await expect(page).toHaveURL(/\/profile$/);
});

test("12b. profile: name and school level are saved and shown on the card", async ({ page }) => {
  await skipSetup(page);
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Profile" }).click();
  const card = page.getByRole("region", { name: "Your profile at a glance" });
  await expect(card.getByText("Add your name")).toBeVisible();
  await page.getByLabel("Name", { exact: true }).fill("Amina Ngo");
  await page.getByRole("radio", { name: "University" }).click();
  await expect(card.getByText("Amina Ngo")).toBeVisible();
  await expect(card.getByText("AN", { exact: true })).toBeVisible();
  await expect(card.getByText("University")).toBeVisible();
  await page.reload();
  await expect(card.getByText("Amina Ngo")).toBeVisible();
  await expect(page.getByRole("radio", { name: "University" })).toBeChecked();
  await page.getByRole("link", { name: "Settings" }).click();
  await expect(page).toHaveURL(/\/settings$/);
});
