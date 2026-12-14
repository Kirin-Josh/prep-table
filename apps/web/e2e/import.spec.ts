import { expect, test, type Page } from "@playwright/test";
import { fulfilGateway, liveClasses, readStore, signIn, skipSetup, toMin, WED_0900, limitOf } from "./helpers";
import { timetableDocx } from "../test/docxFile";

/** 1×1 PNG: the browser shrinks and re-encodes it; the mocked function ignores the pixels. */
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");

const READING = {
  entries: [
    { name: "Maths", day: 0, start: "08:00", end: "10:00", room: "B12", confidence: "high" },
    { name: "Phisics", day: 1, start: "08:00", end: "10:00", room: "", confidence: "low" },
    { name: "English", day: 2, start: "10:00", end: "12:00", room: "", confidence: "high" },
  ],
  warnings: ["Week B was ignored."],
};
const QUOTA = { limit: 3, remaining: 2, resetsOn: "2027-01-01" };

/**
 * Stands in for Appwrite: the import function answers with READING, every other call gets an empty
 * success (sync runs in the background while signed in). Returns the bodies sent to the function.
 */
async function mockAppwrite(page: Page, answer: { status: number; body: object } = { status: 200, body: { result: READING, quota: QUOTA } }, used = 0) {
  const sent: Record<string, unknown>[] = [];
  await page.route(/\.appwrite\.io\/v1\//, async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (await fulfilGateway(route, answer, sent)) return;
    if (url.pathname.endsWith("/tables/ai_usage/rows")) {
      return route.fulfill({ json: { total: used ? 1 : 0, rows: used ? [{ $id: "q1", count: used }] : [] } });
    }
    if (url.pathname.endsWith("/account")) return route.fulfill({ json: { $id: "u1", email: "student@example.com", name: "Amina" } });
    return route.fulfill({ json: { total: 0, rows: [] } });
  });
  return sent;
}

test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: WED_0900 });
});

test("12. (M6) onboarding: upload a class timetable, check it, add a commitment, get a reading plan", async ({ page }) => {
  const sent = await mockAppwrite(page);
  await page.goto("/");
  await expect(page).toHaveURL(/\/setup$/);
  await signIn(page);

  await page.getByLabel("Your name").fill("Amina");
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: /Upload my class timetable/ }).click();

  await expect(page.getByText(`${limitOf("snap")} of ${limitOf("snap")} uploads left this month · resets 1 Jan`)).toBeVisible();
  await expect(page.getByText(/Google’s Gemini reads your file/)).toBeVisible();
  await page.locator('input[type="file"]').setInputFiles({ name: "timetable.png", mimeType: "image/png", buffer: PNG });
  await expect(page.getByRole("heading", { name: "Check your timetable" })).toBeVisible();
  expect(sent).toHaveLength(1);
  expect(sent[0]).toMatchObject({ feature: "snap", input: { target: "classes", mediaType: "image/jpeg", locale: "en" } });

  await expect(page.getByText("We found 3 slots.")).toBeVisible();
  await expect(page.getByText("2 uploads left this month · resets 1 Jan")).toBeVisible();
  await expect(page.getByText("Week B was ignored.")).toBeVisible();
  await expect(page.getByText("Check this", { exact: true })).toHaveCount(1);
  await page.screenshot({ path: "test-results/screens/m6_review.png", fullPage: true });
  // Fix the row the reader wasn't sure about: the flag goes away once edited.
  await page.getByRole("textbox", { name: "Subject (Row 2)" }).fill("Physics");
  await expect(page.getByText("Check this", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Save 3 slots" }).click();

  await expect(page.getByRole("heading", { name: "Anything else in your week?" })).toBeVisible();
  const lessons = await liveClasses(page);
  expect(lessons.map((c) => c.name).sort()).toEqual(["English", "Maths", "Physics"]);

  // Commitments typed in: a long evening shift every Monday.
  await page.getByRole("button", { name: "Type it in instead" }).click();
  await page.getByRole("textbox", { name: "Activity (Row 1)" }).fill("Shop shift");
  await page.getByRole("combobox", { name: /Shop shift: Day/ }).selectOption({ label: "Monday" });
  await page.getByLabel("Shop shift: Starts").fill("16:00");
  await page.getByLabel("Shop shift: Ends").fill("21:30");
  await page.getByRole("button", { name: "Save 1 slot" }).click();

  await expect(page.getByRole("heading", { name: "Reminders" })).toBeVisible();
  await page.getByRole("button", { name: "Finish and plan my study time" }).click();
  await expect(page).toHaveURL(/\/plan\/edit$/);
  await page.getByRole("button", { name: "Build my plan" }).click();
  await expect(page).toHaveURL(/\/plan$/);

  // Sessions show one day at a time; each opens to say how to study and why it is there (§9.5).
  const list = page.locator("section").filter({ has: page.getByRole("heading", { name: "Your sessions" }) });
  const days = list.getByRole("tab", { disabled: false });
  const rows = list.locator("details");
  await expect(rows.first()).toBeVisible();
  let shown = 0;
  for (let d = 0; d < (await days.count()); d++) {
    await days.nth(d).click();
    await expect(days.nth(d)).toHaveAttribute("aria-selected", "true");
    const n = await rows.count();
    expect(n).toBeGreaterThan(0);
    expect(n).toBeLessThanOrEqual(4);
    for (let i = 0; i < n; i++) {
      await rows.nth(i).locator("summary").click();
      await expect(list.locator("details[open]")).toHaveCount(1);
      await expect(rows.nth(i).getByText(/^(Past papers|Active recall( \+ spaced review)?|Review yesterday’s notes|Worked examples): /)).toBeVisible();
    }
    shown += n;
  }
  await list.screenshot({ path: "test-results/screens/m6_plan_sessions.png" });

  // The plan never lands on the commitment, nor within 10 minutes of it.
  const all = await readStore<{ name: string; day: number; start: string; end: string; planId: string | null; deletedAt: number | null; kind: string }>(page, "classes");
  const sessions = all.filter((c) => c.planId && c.deletedAt === null);
  expect(sessions.length).toBeGreaterThan(0);
  expect(shown).toBe(sessions.length);
  for (const s of sessions.filter((s) => s.day === 0)) {
    expect(toMin(s.end) + 10 <= toMin("16:00") || toMin(s.start) >= toMin("21:30") + 10, `${s.start}-${s.end}`).toBe(true);
  }
  expect(all.find((c) => c.name === "Shop shift")?.kind).toBe("commitment");

  // Week view: the commitment is labelled, and Monday's study sessions show their method.
  await page.goto("/week?day=0");
  await expect(page.getByText("Commitment", { exact: true })).toBeVisible();
});

test("13. (M6) signed out: uploading asks for an account, typing it in still works", async ({ page }) => {
  await mockAppwrite(page);
  await skipSetup(page);
  await page.goto("/add?tab=import");
  await expect(page.getByText(/Reading a file needs a free account/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Take a photo or choose a file" })).toBeDisabled();

  await page.getByRole("button", { name: "Type it in instead" }).click();
  await page.getByRole("textbox", { name: "Subject (Row 1)" }).fill("Chemistry");
  await page.getByRole("button", { name: "Save 1 slot" }).click();
  await expect(page).toHaveURL(/\/plan$/);
  expect((await liveClasses(page)).map((c) => c.name)).toEqual(["Chemistry"]);
});

test("14. (M6) offline: the upload button is off and says why", async ({ page, context }) => {
  await mockAppwrite(page);
  await page.goto("/setup");
  await signIn(page);
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: /Upload my class timetable/ }).click();
  await context.setOffline(true);
  await expect(page.getByText(/You’re offline\. Reading a file needs the internet/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Take a photo or choose a file" })).toBeDisabled();
  await context.setOffline(false);
});

async function openUpload(page: Page) {
  await skipSetup(page);
  await signIn(page);
  await page.goto("/add?tab=import");
}
const photo = { name: "timetable.png", mimeType: "image/png", buffer: PNG };

test("15. (AI) an unusable reading opens the form with the rows that could be saved, and saves nothing by itself", async ({ page }) => {
  await mockAppwrite(page, { status: 422, body: { error: "unreadable", quota: { ...QUOTA, remaining: 3 }, partial: { entries: [READING.entries[1]], warnings: [] } } });
  await openUpload(page);
  await page.locator('input[type="file"]').setInputFiles(photo);
  await expect(page.getByText(/We could only read part of it/)).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Subject (Row 1)" })).toHaveValue("Phisics");
  expect(await liveClasses(page)).toHaveLength(0);
});

test("16. (AI) when the reader is busy, the student can type it in right away", async ({ page }) => {
  await mockAppwrite(page, { status: 503, body: { error: "busy", quota: { ...QUOTA, remaining: 3 } } });
  await openUpload(page);
  await page.locator('input[type="file"]').setInputFiles(photo);
  await expect(page.getByText(/The reader is busy right now/)).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Subject (Row 1)" })).toHaveValue("");
});

test("17. (AI) at the monthly limit the upload stops and shows the reset date", async ({ page }) => {
  await mockAppwrite(page, undefined, limitOf("snap"));
  await openUpload(page);
  await expect(page.getByText(/You’ve used this month’s uploads\. You get more on 1 Jan/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Take a photo or choose a file" })).toBeDisabled();
});

/** Fires a real drag event carrying files, as a desktop browser does. Returns whether the app took it over. */
const drag = (page: Page, type: "dragover" | "drop", files: { name: string; type: string }[]) =>
  page.evaluate(
    ([type, files, b64]) => {
      const dt = new DataTransfer();
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      for (const f of files) dt.items.add(new File([f.name.endsWith(".docx") ? "not a picture" : bytes], f.name, { type: f.type }));
      return !document.body.dispatchEvent(new DragEvent(type, { dataTransfer: dt, bubbles: true, cancelable: true }));
    },
    [type, files, PNG.toString("base64")] as const,
  );
const png = { name: "timetable.png", type: "image/png" };
const pdf = { name: "timetable.pdf", type: "application/pdf" };

test("22. (M6) drag and drop a timetable: PDF is read, wrong drops are explained or ignored", async ({ page }) => {
  const sent = await mockAppwrite(page);
  await page.goto("/");
  await expect(page).toHaveURL(/\/setup$/);
  await page.getByLabel("Your name").fill("Amina");
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: /Upload my class timetable/ }).click();

  // Signed out: nothing is sent, and the browser doesn't open the file over the app.
  await expect(page.getByRole("button", { name: "Take a photo or choose a file" })).toBeDisabled();
  expect(await drag(page, "drop", [png])).toBe(true);
  expect(sent).toHaveLength(0);

  await page.goto("/setup");
  await signIn(page);
  await page.getByLabel("Your name").fill("Amina");
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: /Upload my class timetable/ }).click();
  await expect(page.getByRole("button", { name: "Take a photo or choose a file" })).toBeEnabled();

  await drag(page, "drop", [png, pdf]);
  await expect(page.getByText("Drop one file at a time.")).toBeVisible();
  await drag(page, "drop", [{ name: "timetable.docx", type: "application/msword" }]);
  await expect(page.getByText(/We can’t open this file/)).toBeVisible();
  expect(sent).toHaveLength(0);
  expect(await drag(page, "dragover", [pdf])).toBe(true);
  await page.screenshot({ path: "test-results/screens/m6_drop.png" });
  await drag(page, "drop", [pdf]);
  await expect(page.getByRole("heading", { name: "Check your timetable" })).toBeVisible();
  expect(sent.at(-1)).toMatchObject({ feature: "snap", input: { target: "classes", mediaType: "application/pdf" } });

  // Reviewing: a stray drop must not lose the edits or use another photo.
  const before = sent.length;
  expect(await drag(page, "drop", [pdf])).toBe(true);
  await expect(page.getByText("We found 3 slots.")).toBeVisible();
  expect(sent).toHaveLength(before);
});

test("23. (M6) a Word timetable is sent as text; an old .doc says what to do", async ({ page }) => {
  const sent = await mockAppwrite(page);
  await openUpload(page);
  const input = page.locator('input[type="file"]');
  await input.setInputFiles({ name: "timetable.doc", mimeType: "application/msword", buffer: Buffer.from("d0cf11e0a1b11ae1", "hex") });
  await expect(page.getByText(/old \.doc format or has a password/)).toBeVisible();
  expect(sent).toHaveLength(0);

  await input.setInputFiles({ name: "timetable.docx", mimeType: "", buffer: timetableDocx() });
  await expect(page.getByRole("heading", { name: "Check your timetable" })).toBeVisible();
  expect(sent).toHaveLength(1);
  expect(sent[0]).toEqual({ feature: "snap", input: { target: "classes", locale: "en", text: "Time | Monday\n08:00–10:00 | Maths B12" } });
});

test("24. (M6) a file covering several classes asks which one, and saves only that one", async ({ page }) => {
  const slot = (name: string, group: string) => ({ name, day: 0, start: "16:00", end: "17:00", room: "", confidence: "high", group });
  const entries = [slot("Literature", "Form 5 Arts"), slot("Chemistry", "Form 5 Sciences"), { ...slot("Assembly", ""), day: 1, group: undefined }];
  await mockAppwrite(page, { status: 200, body: { result: { entries, warnings: [] }, quota: QUOTA } });
  await openUpload(page);
  await page.locator('input[type="file"]').setInputFiles(photo);
  await expect(page.getByRole("heading", { name: "Which class are you in?" })).toBeVisible();
  await page.screenshot({ path: "test-results/screens/m6_pick_class.png" });
  await page.getByRole("button", { name: /Form 5 Arts/ }).click();
  await expect(page.getByRole("textbox", { name: "Subject (Row 1)" })).toHaveValue("Literature");
  // Wrong one: choose again without another upload.
  await page.getByRole("button", { name: "Pick another class" }).click();
  await page.getByRole("button", { name: /Form 5 Sciences/ }).click();
  await page.getByRole("button", { name: "Save 2 slots" }).click();
  await expect(page).toHaveURL(/\/plan$/);
  expect((await liveClasses(page)).map((c) => c.name).sort()).toEqual(["Assembly", "Chemistry"]);
});
