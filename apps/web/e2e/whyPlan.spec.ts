import { expect, test, type Page } from "@playwright/test";
import { fulfilGateway, generate, signIn, skipSetup, WED_0900 } from "./helpers";

const WHY = { explanation: "Maths gets the most time because you find it hard.", tip: "Do two Maths problems alone on Thursday." };

async function mockGateway(page: Page, answer: { status: number; body: object }) {
  const sent: Record<string, any>[] = [];
  await page.route(/\.appwrite\.io\/v1\//, async (route) => {
    if (await fulfilGateway(route, answer, sent)) return;
    if (new URL(route.request().url()).pathname.endsWith("/account")) return route.fulfill({ json: { $id: "u1", email: "student@example.com", name: "Amina" } });
    return route.fulfill({ json: { total: 0, rows: [] } });
  });
  return sent;
}

async function makePlan(page: Page) {
  await page.clock.install({ time: WED_0900 });
  await skipSetup(page);
  await generate(page, "Maths, 3\nPhysics, 2");
  await expect(page).toHaveURL(/\/week$/);
  await page.goto("/plan/edit");
  await page.getByRole("radiogroup", { name: "Maths comfort level" }).getByRole("radio", { name: "Struggling" }).click();
  await page.getByRole("button", { name: "Build my plan" }).click();
  await expect(page).toHaveURL(/\/plan$/);
}
const open = (page: Page) => page.getByRole("button", { name: "Why this plan?" }).click();

test("25. (AI) why this plan: explains once, then opens from the device, also offline", async ({ page, context }) => {
  const sent = await mockGateway(page, { status: 200, body: { result: WHY, quota: { limit: null, remaining: null, resetsOn: "2027-01-01" } } });
  await makePlan(page);
  await signIn(page);
  await open(page);
  const sheet = page.getByRole("dialog", { name: "Why this plan?" });
  await expect(sheet.getByText(/Your name and email are not sent/)).toBeVisible();
  expect(sent).toHaveLength(0); // nothing leaves before the student asks
  await sheet.getByRole("button", { name: "Explain my plan" }).click();
  await expect(sheet.getByText(WHY.explanation)).toBeVisible();
  await expect(sheet.getByText(WHY.tip)).toBeVisible();
  await expect(sheet.getByText(/Written automatically/)).toBeVisible();
  await page.screenshot({ path: "test-results/screens/why_plan.png" });

  expect(sent).toHaveLength(1);
  expect(sent[0]).toMatchObject({ feature: "whyPlan", input: { locale: "en", facts: { subjects: [{ name: "Maths", level: 3 }, { name: "Physics", level: 2 }] } } });
  expect(JSON.stringify(sent[0])).not.toContain("Amina");

  await page.keyboard.press("Escape");
  await context.setOffline(true);
  await open(page);
  await expect(sheet.getByText(WHY.explanation)).toBeVisible();
  await context.setOffline(false);

  // Another plan needs another explanation.
  await page.goto("/plan/edit");
  await page.getByRole("radiogroup", { name: "Physics comfort level" }).getByRole("radio", { name: "Struggling" }).click();
  await page.getByRole("button", { name: "Build my plan" }).click();
  await expect(page).toHaveURL(/\/plan$/);
  await open(page);
  await expect(sheet.getByRole("button", { name: "Explain my plan" })).toBeVisible();
  expect(sent).toHaveLength(1);
});

test("26. (AI) why this plan: busy can be retried; signed out asks for an account", async ({ page }) => {
  await mockGateway(page, { status: 503, body: { error: "busy" } });
  await makePlan(page);
  await open(page);
  const sheet = page.getByRole("dialog", { name: "Why this plan?" });
  await expect(sheet.getByText(/needs a free account/)).toBeVisible();
  await expect(sheet.getByRole("button", { name: "Explain my plan" })).toBeDisabled();
  await page.keyboard.press("Escape");
  await signIn(page);
  await open(page);
  await sheet.getByRole("button", { name: "Explain my plan" }).click();
  await expect(sheet.getByRole("alert")).toHaveText(/busy right now/);
  await expect(sheet.getByRole("button", { name: "Try again" })).toBeEnabled();
});
