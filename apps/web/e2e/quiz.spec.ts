import { expect, test, type Page } from "@playwright/test";
import { cachedElsewhere, fulfilGateway, generate, readStore, signIn, skipSetup, WED_0900, limitOf } from "./helpers";

const question = (n: number, kind: string) => ({ kind, q: `Question number ${n}?`, choices: [`wrong ${n}a`, `right ${n}`, `wrong ${n}b`, `wrong ${n}c`], answer: 1, why: `Reason ${n}.`, source: `line ${n} of the notes` });
const QUIZ = { problem: "none", topic: "Photosynthesis", cut: false, questions: [question(1, "apply"), question(2, "multiStep"), question(3, "analyse"), question(4, "evaluate"), question(5, "mistake")] };
const QUOTA = { limit: 1, remaining: 0, resetsOn: "2026-12-14" };
const NOTES = "Photosynthesis is how green plants make glucose from carbon dioxide and water with light. Oxygen is released. Guard cells close the stomata at night.";

async function mockGateway(page: Page, answer: { status: number; body: object }) {
  const sent: Record<string, any>[] = [];
  await page.route(/\.appwrite\.io\/v1\//, async (route) => {
    if (await fulfilGateway(route, answer, sent)) return;
    if (new URL(route.request().url()).pathname.endsWith("/account")) return route.fulfill({ json: { $id: "u1", email: "student@example.com", name: "Amina" } });
    return route.fulfill({ json: { total: 0, rows: [] } });
  });
  return sent;
}

test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: WED_0900 });
});

const toQuiz = (page: Page) => page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Quiz" }).click();

test("27. (AI) quiz: notes become questions, answers are explained, the score is kept, and it can be retaken offline", async ({ page, context }) => {
  const sent = await mockGateway(page, { status: 200, body: { result: QUIZ, quota: QUOTA } });
  await skipSetup(page);
  await generate(page, "Biology, 2\nMaths, 2");
  await expect(page).toHaveURL(/\/week$/);
  await signIn(page);
  // Ask with the service worker in charge, as on every visit after the first.
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await toQuiz(page);
  await page.getByRole("button", { name: "New quiz" }).click();
  const sheet = page.getByRole("dialog", { name: "New quiz" });
  await expect(sheet.getByText(`${limitOf("quiz")} of ${limitOf("quiz")} left this week, more on 14 Dec`)).toBeVisible();
  await sheet.getByLabel("Subject (optional)").selectOption("Biology");
  await sheet.getByLabel("Or type or paste your notes").fill("Too short");
  await sheet.getByRole("button", { name: "Make a quiz from this text" }).click();
  await expect(sheet.getByRole("alert")).toHaveText(/Add a little more/);
  await page.screenshot({ path: "test-results/screens/quiz_new.png" });
  await sheet.getByLabel("Or type or paste your notes").fill(NOTES);
  await sheet.getByRole("button", { name: "Make a quiz from this text" }).click();

  await expect(page.getByText("Question 1 of 5")).toBeVisible();
  expect(sent).toEqual([{ feature: "quiz", input: { text: NOTES, subject: "Biology", level: "secondary" } }]);
  expect(await cachedElsewhere(page)).toEqual([]);
  // One wrong, four right.
  await page.getByRole("button", { name: "wrong 1a" }).click();
  await expect(page.getByText("Not quite.")).toBeVisible();
  await expect(page.getByText("Reason 1.")).toBeVisible();
  await expect(page.getByText(/From your notes: “line 1/)).toBeVisible();
  await page.getByRole("button", { name: "right 1" }).click({ force: true }); // too late to change
  await expect(page.getByText("Not quite.")).toBeVisible();
  await page.screenshot({ path: "test-results/screens/quiz_answer.png", fullPage: true });
  for (let n = 2; n <= 5; n++) {
    await page.getByRole("button", { name: "Next question" }).click();
    await page.getByRole("button", { name: `right ${n}` }).click();
    await expect(page.getByText("Correct!")).toBeVisible();
  }
  await page.getByRole("button", { name: "See my score" }).click();
  await expect(page.getByRole("heading", { name: "4 out of 5" })).toBeVisible();
  await expect(page.getByText("Right answer: right 1")).toBeVisible();
  await expect(page.getByText("Right answer: right 2")).toHaveCount(0);
  await page.screenshot({ path: "test-results/screens/quiz_score.png", fullPage: true });
  await page.getByRole("button", { name: "Done" }).click();
  await expect(page.getByRole("button", { name: /Photosynthesis Biology · 5 questions 80% Strong/ })).toBeVisible();
  await page.screenshot({ path: "test-results/screens/quiz_list.png" });

  await context.setOffline(true);
  await page.getByRole("button", { name: /^Photosynthesis/ }).click();
  await page.getByRole("button", { name: "right 1" }).click();
  await expect(page.getByText("Correct!")).toBeVisible();
  await context.setOffline(false);
  await page.getByRole("button", { name: "Back to quizzes" }).click();

  await page.getByRole("button", { name: "Delete quiz: Photosynthesis" }).click();
  await page.getByRole("button", { name: "Delete?" }).click();
  await expect(page.getByText("No quizzes yet")).toBeVisible();
  expect(await readStore(page, "quizzes")).toHaveLength(0);
});

test("28. (AI) quiz: homework is refused kindly and nothing is saved; signed out asks for an account", async ({ page }) => {
  await mockGateway(page, { status: 200, body: { result: { problem: "assignment", topic: "", questions: [], cut: false }, quota: { ...QUOTA, remaining: 1 } } });
  await skipSetup(page);
  await toQuiz(page);
  await page.getByRole("button", { name: "New quiz" }).click();
  const sheet = page.getByRole("dialog", { name: "New quiz" });
  await expect(sheet.getByText(/need a free account/)).toBeVisible();
  await expect(sheet.getByRole("button", { name: "Photo, PDF or Word file" })).toBeDisabled();
  await page.keyboard.press("Escape");
  await signIn(page);
  await page.getByRole("button", { name: "New quiz" }).click();
  await sheet.getByLabel("Or type or paste your notes").fill(NOTES);
  await sheet.getByRole("button", { name: "Make a quiz from this text" }).click();
  await expect(sheet.getByRole("alert")).toHaveText(/looks like homework/);
  // What was typed is still there to change.
  await expect(sheet.getByLabel("Or type or paste your notes")).toHaveValue(NOTES);
  expect(await readStore(page, "quizzes")).toHaveLength(0);
});
