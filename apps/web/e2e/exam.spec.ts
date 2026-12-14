import { expect, test, type Page } from "@playwright/test";
import { cachedElsewhere, fulfilGateway, generate, PLUS, readStore, signIn, skipSetup, toMin, WED_0900, type DbClass } from "./helpers";

const topic = (name: string, covers = "", size = 2) => ({ name, covers, size });
const FOUND = { problem: "none", topics: [topic("Sets", "unions, intersections", 1), topic("Functions"), topic("Trigonometry", "sine rule", 3), topic("Vectors")] };
const QUOTA = { limit: 10, remaining: 9, resetsOn: "2027-01-01" };
interface DbExamPlan {
  sessions: { date: string; start: string; end: string; kind: string; topicIds: string[]; done: boolean }[];
  topics: { name: string; level: number }[];
}

async function mockGateway(page: Page, answer: { status: number; body: object }) {
  const sent: Record<string, any>[] = [];
  await page.route(/\.appwrite\.io\/v1\//, async (route) => {
    if (await fulfilGateway(route, answer, sent)) return;
    if (new URL(route.request().url()).pathname.endsWith("/account")) return route.fulfill({ json: { $id: "u1", email: "student@example.com", name: "Amina" } });
    return route.fulfill({ json: { total: 0, rows: [] } });
  });
  return sent;
}
const noSideScroll = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: WED_0900 });
});

test("32. (Plus) exam plan: syllabus to topics to dated sessions, ticked, moved when missed, and usable offline", async ({ page, context }) => {
  test.skip(!PLUS, "built without Plus");
  const sent = await mockGateway(page, { status: 200, body: { result: FOUND, quota: QUOTA } });
  await skipSetup(page);
  await generate(page, "Maths, 3\nPhysics, 2");
  await expect(page).toHaveURL(/\/week$/);
  await signIn(page);
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Study plan" }).click();
  await page.getByRole("link", { name: "Plan for an exam" }).click();

  await expect(page.getByText("Step 1 of 3")).toBeVisible();
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByText("Write the subject.")).toBeVisible();
  await page.getByLabel("Subject").fill("Maths");
  await page.getByLabel("Date").fill("2026-12-09"); // today
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByText(/Choose a date from tomorrow/)).toBeVisible();
  await page.getByLabel("Date").fill("2026-12-23");
  await noSideScroll(page);
  await page.screenshot({ path: "test-results/screens/exam_1.png", fullPage: true });
  await page.getByRole("button", { name: "Continue" }).click();

  await expect(page.getByRole("heading", { name: "What’s in the Maths exam?" })).toBeVisible();
  await page.getByLabel("Or paste the list").fill("Sets, Functions, Trigonometry, Vectors");
  await page.screenshot({ path: "test-results/screens/exam_2.png", fullPage: true });
  await page.getByRole("button", { name: "Find the topics in this text" }).click();

  await expect(page.getByRole("heading", { name: "Your Maths topics" })).toBeVisible();
  expect(sent).toEqual([{ feature: "examTopics", input: { text: "Sets, Functions, Trigonometry, Vectors", subject: "Maths" } }]);
  expect(await cachedElsewhere(page)).toEqual([]);
  const preview = page.getByText(/sessions before the exam, kept clear/);
  await expect(preview).toHaveText(/^14 sessions/);
  // The preview is the real plan: a harder topic gets one more session once the days have room for it.
  const perDay = page.getByRole("radiogroup", { name: "Sessions a day, at most" });
  await perDay.getByRole("radio", { name: "2" }).click();
  await page.getByRole("radiogroup", { name: "How well you know Vectors" }).getByRole("radio", { name: "New or hard" }).click();
  await expect(preview).toHaveText(/^15 sessions/);
  await perDay.getByRole("radio", { name: "1" }).click();
  await page.getByRole("button", { name: "Remove topic 2" }).click();
  await expect(page.getByLabel("Topic 2", { exact: true })).toHaveValue("Trigonometry");
  await noSideScroll(page);
  await page.screenshot({ path: "test-results/screens/exam_3.png", fullPage: true });
  await page.getByRole("button", { name: "Make my exam plan" }).click();

  await expect(page).toHaveURL(/\/exam\?id=/);
  await expect(page.getByText("14 days left")).toBeVisible();
  const [plan] = await readStore<DbExamPlan>(page, "examPlans");
  expect(plan!.topics.map((x) => x.name)).toEqual(["Sets", "Trigonometry", "Vectors"]);
  expect(plan!.sessions.every((s) => s.date >= "2026-12-09" && s.date < "2026-12-23")).toBe(true);
  const classes = await readStore<DbClass>(page, "classes");
  for (const s of plan!.sessions) {
    const day = (new Date(`${s.date}T00:00:00Z`).getUTCDay() + 6) % 7;
    expect(classes.some((c) => c.deletedAt === null && c.day === day && toMin(c.start) < toMin(s.end) && toMin(c.end) > toMin(s.start))).toBe(false);
  }
  const total = plan!.sessions.length;
  await expect(page.getByText(`0 of ${total} sessions done`)).toBeVisible();
  await noSideScroll(page);
  await page.screenshot({ path: "test-results/screens/exam_plan.png", fullPage: true });

  await context.setOffline(true);
  await page.getByRole("checkbox", { name: "Done: Learn, Sets" }).click();
  await expect(page.getByText(`1 of ${total} sessions done`)).toBeVisible();

  // The exam is a deadline now, and today's session is on the week.
  await page.goto("/deadlines");
  await page.getByRole("link", { name: "Revision plan: Maths exam" }).click();
  await expect(page.getByText("14 days left")).toBeVisible();
  await page.goto("/week");
  const today = page.getByRole("link", { name: /Sets Maths · Learn/ });
  await expect(today).toBeVisible();
  await page.screenshot({ path: "test-results/screens/exam_week.png", fullPage: true });
  await context.setOffline(false);

  // Four days later, nothing else ticked.
  await page.clock.setFixedTime(new Date("2026-12-13T08:00:00Z"));
  await page.goto("/plan");
  await page.getByRole("link", { name: /^Maths/ }).click();
  await expect(page.getByText("10 days left")).toBeVisible();
  await expect(page.getByText(/went by without a tick/)).toBeVisible();
  await page.screenshot({ path: "test-results/screens/exam_missed.png", fullPage: true });
  await page.getByRole("button", { name: "Move them to new times" }).click();
  await expect(page.getByText(/went by without a tick/)).toHaveCount(0);
  const [moved] = await readStore<DbExamPlan>(page, "examPlans");
  expect(moved!.sessions.filter((s) => s.done)).toHaveLength(1);
  expect(moved!.sessions.filter((s) => !s.done).every((s) => s.date >= "2026-12-13")).toBe(true);

  await page.getByRole("link", { name: "Change topics or times" }).click();
  await expect(page.getByLabel("Topic 3", { exact: true })).toHaveValue("Vectors");
  await page.getByRole("radiogroup", { name: "Sessions a day, at most" }).getByRole("radio", { name: "2" }).click();
  await page.getByRole("button", { name: "Update my plan" }).click();
  await expect(page.getByText("10 days left")).toBeVisible();
  await page.getByRole("button", { name: "Delete this plan" }).click();
  await page.getByRole("button", { name: "Tap again to delete" }).click();
  await expect(page).toHaveURL(/\/plan$/);
  expect(await readStore(page, "examPlans")).toHaveLength(0);
});

test("33. (Plus) exam plan without AI: from a deadline, signed out, topics typed, short time explained; deleting the exam hides it", async ({ page }) => {
  test.skip(!PLUS, "built without Plus");
  await mockGateway(page, { status: 503, body: { error: "busy" } });
  await skipSetup(page);
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Deadlines" }).click();
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await page.getByLabel("What’s due?").fill("Physics test");
  await page.getByRole("radio", { name: "Exam" }).click();
  await page.getByLabel("Date").fill("2026-12-10");
  await page.getByRole("button", { name: "Add deadline" }).click();
  await page.getByRole("link", { name: "Plan revision: Physics test" }).click();

  await expect(page.getByText("Step 2 of 3")).toBeVisible();
  await expect(page.getByRole("button", { name: "Photo, PDF or Word file" })).toBeDisabled();
  await page.getByRole("button", { name: "I’ll type the topics myself" }).click();
  await page.getByRole("button", { name: "Make my exam plan" }).click();
  await expect(page.getByText("Add at least one topic.")).toBeVisible();
  for (let n = 1; n <= 4; n++) {
    if (n > 3) await page.getByRole("button", { name: "Add a topic" }).click();
    await page.getByLabel(`Topic ${n}`, { exact: true }).fill(`Chapter ${n}`);
  }
  // One evening session can hold three topics.
  await expect(page.getByText(/This topic doesn’t fit before the exam: Chapter 4/)).toBeVisible();
  await page.getByRole("radiogroup", { name: "Sessions a day, at most" }).getByRole("radio", { name: "3" }).click();
  await expect(page.getByText(/doesn’t fit/)).toHaveCount(0);
  await page.getByRole("button", { name: "Make my exam plan" }).click();
  await expect(page.getByText("1 day left")).toBeVisible();

  await page.goto("/deadlines");
  await page.getByRole("button", { name: "Delete Physics test" }).click();
  await page.getByRole("button", { name: "Tap again to delete" }).click();
  await expect(page.getByText("No deadlines yet")).toBeVisible();
  await page.goto("/plan");
  await expect(page.getByRole("link", { name: "Plan for an exam" })).toBeVisible();
  await expect(page.getByRole("link", { name: /^Physics test/ })).toHaveCount(0);
});

test("34. (Plus) on the free plan the exam planner isn't offered, and its address says why", async ({ page }) => {
  test.skip(PLUS, "built with Plus");
  await skipSetup(page);
  await page.goto("/plan");
  await expect(page.getByRole("heading", { name: "Study plan" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Plan for an exam" })).toHaveCount(0);
  await page.goto("/exam/new");
  await expect(page.getByText(/part of Plus, which isn’t open yet/)).toBeVisible();
});
