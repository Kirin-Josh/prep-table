import { expect, test } from "@playwright/test";
import { skipSetup, WED_0900 } from "./helpers";

// A device that hasn't seen the tour (the other tests start with it seen).
test.use({ storageState: { cookies: [], origins: [] } });

test("37. first visit: a short tour points at every button, stays on screen, and doesn't come back", async ({ page }) => {
  await page.clock.install({ time: WED_0900 });
  await page.goto("/");
  await expect(page).toHaveURL(/\/setup$/);
  // Setup comes first: the tour waits until it is finished or skipped.
  await page.waitForTimeout(800);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("button", { name: "Skip setup" }).click();
  const intro = page.getByRole("dialog");

  const titles = ["Your week", "Upload your timetable", "Quick add", "Study plan", "Quiz", "Deadlines", "Profile", "Settings"];
  for (const [i, name] of titles.entries()) {
    await expect(intro.getByRole("heading", { name })).toBeVisible();
    await expect(intro.getByText(`${i + 1} of ${titles.length}`)).toBeVisible();
    const button = intro.getByRole("button", { name: i === titles.length - 1 ? "Start" : "Next" });
    const at = (await button.boundingBox())!;
    expect(at.x + at.width).toBeLessThanOrEqual(360);
    expect(at.y + at.height).toBeLessThanOrEqual(780);
    await page.waitForTimeout(250);
    await page.screenshot({ path: `test-results/screens/intro_${i + 1}.png` });
    await button.click();
  }
  await expect(intro).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("heading", { name: "My timetable" })).toBeVisible();
  await page.waitForTimeout(800);
  await expect(intro).toHaveCount(0);

  // Settings brings it back.
  await page.goto("/settings");
  await page.getByRole("button", { name: "Show the intro again" }).click();
  await expect(intro.getByRole("heading", { name: "Your week" })).toBeVisible();
  // Escape skips it too.
  await page.keyboard.press("Escape");
  await expect(intro).toHaveCount(0);
});

test("38. the tour can be skipped at once, and the app works straight after", async ({ page }) => {
  await skipSetup(page);
  const intro = page.getByRole("dialog");
  await intro.getByRole("button", { name: "Skip intro" }).click();
  await expect(intro).toHaveCount(0);
  await page.getByRole("link", { name: "Study plan" }).click();
  await expect(page).toHaveURL(/\/plan$/);
  await page.waitForTimeout(800);
  await expect(intro).toHaveCount(0);
});

test.describe("French", () => {
  test.use({ locale: "fr-FR" });
  test("39. the tour in French, for someone who starts on the study plan", async ({ page }) => {
    await page.goto("/setup");
    await page.getByRole("button", { name: "Passer", exact: true }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Passer l’intro" }).waitFor();
    await page.goto("/plan");
    const intro = page.getByRole("dialog");
    await expect(intro.getByText("1 sur 5")).toBeVisible();
    for (let i = 0; i < 4; i++) await intro.getByRole("button", { name: "Suivant" }).click();
    await page.waitForTimeout(250);
    await page.screenshot({ path: "test-results/screens/intro_fr.png" });
    await intro.getByRole("button", { name: "Commencer" }).click();
    await expect(intro).toHaveCount(0);
  });
});
