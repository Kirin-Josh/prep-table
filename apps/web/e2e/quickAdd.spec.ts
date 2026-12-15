import { expect, test, type Page } from "@playwright/test";
import { fulfilGateway, liveClasses, readStore, signIn, skipSetup, WED_0900, limitOf } from "./helpers";

const QUOTA = { limit: 30, remaining: 29, resetsOn: "2027-01-01" };
const slot = (day: number) => ({ name: "Maths", day, start: "08:00", end: "10:00", room: "A12", confidence: "high" });

async function mockGateway(page: Page, answer: { status: number; body: object }) {
  const sent: Record<string, any>[] = [];
  await page.route(/\.appwrite\.io\/v1\//, async (route) => {
    const req = route.request();
    const { pathname } = new URL(req.url());
    if (await fulfilGateway(route, answer, sent)) return;
    if (pathname.endsWith("/account")) return route.fulfill({ json: { $id: "u1", email: "student@example.com", name: "Amina" } });
    return route.fulfill({ json: { total: 0, rows: [] } });
  });
  return sent;
}

test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: WED_0900 });
});

test("18. (AI) quick add: one sentence becomes two classes, saved only after confirming", async ({ page }) => {
  const sent = await mockGateway(page, { status: 200, body: { result: { classes: [slot(0), slot(2)], deadlines: [] }, quota: QUOTA } });
  await skipSetup(page);
  await signIn(page);
  await page.getByRole("button", { name: "Quick add" }).click();
  await expect(page.getByText(`${limitOf("quickAdd")} of ${limitOf("quickAdd")} left this month`)).toBeVisible();
  await page.getByLabel(/Type it the way you’d say it/).fill("Maths lundi et mercredi 8h–10h salle A12");
  await page.getByRole("button", { name: "Continue", exact: true }).click();

  await expect(page.getByRole("textbox", { name: "Subject (Row 2)" })).toHaveValue("Maths");
  expect(sent[0]).toEqual({ feature: "quickAdd", input: { text: "Maths lundi et mercredi 8h–10h salle A12", timeZone: "Africa/Douala", subjects: [] } });
  expect(await liveClasses(page)).toHaveLength(0);
  await page.screenshot({ path: "test-results/screens/quick_add_classes.png" });

  await page.getByRole("button", { name: "Add 2 items" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  expect((await liveClasses(page)).map((c) => c.day).sort()).toEqual([0, 2]);
});

test("19. (AI) quick add: a pasted message becomes a deadline, in the student's time zone", async ({ page }) => {
  const deadline = { title: "Linked lists report", kind: "homework", subject: "Algorithms", date: "2026-12-14", time: "", confidence: "high" };
  await mockGateway(page, { status: 200, body: { result: { classes: [], deadlines: [deadline] }, quota: QUOTA } });
  await skipSetup(page);
  await signIn(page);
  await page.goto("/deadlines");
  await page.getByRole("button", { name: "Quick add" }).click();
  await page.getByLabel(/Type it the way you’d say it/).fill("[12/12, 14:03] Jean: Linked lists report due next Monday");
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  // No time was given, so the default is flagged.
  await expect(page.getByText("Check this", { exact: true })).toBeVisible();
  await page.screenshot({ path: "test-results/screens/quick_add_deadline.png" });
  await page.getByLabel("Linked lists report: Time").fill("12:00");
  await page.getByRole("button", { name: "Add 1 item" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "Linked lists report" })).toBeVisible();
  const [task] = await readStore<{ dueAt: number; subject: string }>(page, "tasks");
  expect(task).toMatchObject({ dueAt: Date.UTC(2026, 11, 14, 11), subject: "Algorithms" });
});

test("20. (AI) quick add: when the AI is busy, the text carries over to the form", async ({ page }) => {
  await mockGateway(page, { status: 503, body: { error: "busy" } });
  await skipSetup(page);
  await signIn(page);
  await page.getByRole("button", { name: "Quick add" }).click();
  await page.getByLabel(/Type it the way you’d say it/).fill("Physics lab report");
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(page.getByText(/busy right now/)).toBeVisible();
  await page.getByRole("button", { name: "+ Deadline" }).click();
  await expect(page.getByRole("textbox", { name: "What’s due? (Row 1)" })).toHaveValue("Physics lab report");
});

test("21. (AI) quick add signed out: asks for an account", async ({ page }) => {
  await mockGateway(page, { status: 401, body: { error: "unauthorized" } });
  await skipSetup(page);
  await page.getByRole("button", { name: "Quick add" }).click();
  await expect(page.getByText(/Quick add needs a free account/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Continue", exact: true })).toBeDisabled();
});

test("44. (AI) asks once whether the student is 18 or older; under 18, AI stays off and Profile can change the answer", async ({ page }) => {
  const prefs: Record<string, unknown>[] = [];
  await page.route(/\.appwrite\.io\/v1\//, async (route) => {
    const req = route.request();
    const { pathname } = new URL(req.url());
    if (pathname.endsWith("/account/prefs")) {
      if (req.method() === "PATCH") {
        prefs.push(req.postDataJSON().prefs);
        return route.fulfill({ json: { $id: "u1", prefs: req.postDataJSON().prefs } });
      }
      return route.fulfill({ json: { theme: "dark" } });
    }
    if (pathname.endsWith("/account")) return route.fulfill({ json: { $id: "u1", email: "student@example.com", name: "Amina" } });
    return route.fulfill({ json: { total: 0, rows: [] } });
  });
  await skipSetup(page);
  await signIn(page, null);
  await page.getByRole("button", { name: "Quick add" }).click();
  await expect(page.getByText(/Are you 18 or older\?/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Continue", exact: true })).toBeDisabled();
  await page.screenshot({ path: "test-results/screens/age_question.png" });

  await page.getByRole("button", { name: "No", exact: true }).click();
  await expect(page.getByText(/AI features are only for students 18 and older/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Continue", exact: true })).toBeDisabled();
  // Saved on the account, keeping its other preferences.
  expect(prefs).toEqual([{ theme: "dark", adult: false }]);

  await page.goto("/profile");
  const sw = page.getByRole("switch", { name: /18 or older/ });
  await expect(sw).toHaveAttribute("aria-checked", "false");
  await sw.click();
  await expect(sw).toHaveAttribute("aria-checked", "true");
  expect(prefs[1]).toEqual({ theme: "dark", adult: true });

  await page.goto("/week");
  await page.getByRole("button", { name: "Quick add" }).click();
  await expect(page.getByText(/Are you 18 or older\?/)).toHaveCount(0);
  await expect(page.getByLabel(/Type it the way you’d say it/)).toBeVisible();
});

test("45. reminders with the app closed: Settings asks to sign in, then offers the switch", async ({ page }) => {
  await page.route(/\.appwrite\.io\/v1\//, (route) => route.fulfill({ json: { total: 0, rows: [] } }));
  await skipSetup(page);
  await page.goto("/settings");
  await expect(page.getByText("To get reminders when the app is closed, sign in.")).toBeVisible();
  await expect(page.getByRole("switch", { name: "Remind me when the app is closed" })).toHaveCount(0);
  await signIn(page);
  await page.reload();
  await expect(page.getByRole("switch", { name: "Remind me when the app is closed" })).toHaveAttribute("aria-checked", "false");
  await page.screenshot({ path: "test-results/screens/settings_push.png", fullPage: true });
});
