import { expect, test } from "@playwright/test";
import { generate, liveClasses, readStore, skipSetup, toMin, WED_0900 } from "./helpers";

test.beforeEach(async ({ page }, info) => {
  if (!info.title.startsWith("5.")) await page.clock.install({ time: WED_0900 });
});

test("1. first visit shows setup; finishing builds a timetable; reload keeps it and skips setup", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/setup$/);
  await expect(page.getByRole("heading", { name: "Let’s build your week" })).toBeVisible();

  await page.getByLabel("Your name").fill("Amina");
  await page.getByRole("button", { name: /University/ }).click();
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: /Answer a few questions/ }).click();

  await page.getByRole("textbox", { name: "Subject 1" }).fill("Maths");
  await page.getByRole("button", { name: "+ Add a subject" }).click();
  await page.getByRole("textbox", { name: "Subject 2" }).fill("Physics");
  await page.getByRole("button", { name: "Next" }).click();
  await expect(page.getByRole("heading", { name: /When are your classes/ })).toBeVisible();
  await expect(page.getByLabel("Day starts")).toHaveValue("08:00");
  await page.getByRole("button", { name: "Next" }).click();
  // §9.4: the commitments step is optional.
  await expect(page.getByRole("heading", { name: "Anything else in your week?" })).toBeVisible();
  await page.getByRole("button", { name: "Skip this step" }).click();

  await page.getByRole("radio", { name: "5 min", exact: true }).click();
  await page.getByRole("button", { name: "Finish and plan my study time" }).click();

  // With lessons in place, setup hands over to the plan questions.
  await expect(page).toHaveURL(/\/plan\/edit$/);
  expect(await liveClasses(page)).toHaveLength(4);
  await page.goto("/week");
  await expect(page.getByRole("heading", { name: "My timetable" })).toBeVisible();

  await page.reload();
  await expect(page).toHaveURL(/\/week$/);
  await expect(page.getByRole("heading", { name: "My timetable" })).toBeVisible();
  const [profile] = await readStore<{ onboarded: boolean; name: string; leadMinutes: number }>(page, "profile");
  expect(profile).toMatchObject({ onboarded: true, name: "Amina", leadMinutes: 5 });
});

test("2. skip setup, add a class: it shows on the right day and in Next class", async ({ page }) => {
  await skipSetup(page);
  await page.getByRole("link", { name: "Add a class" }).click();
  await page.getByLabel("Subject").fill("Physics");
  await page.getByRole("radio", { name: "Thursday" }).click();
  await page.getByLabel("Starts").fill("13:00");
  await page.getByLabel("Ends").fill("14:30");
  await page.getByLabel("Room").fill("Amphi 500");
  await page.getByRole("button", { name: "Add to Thursday" }).click();

  await expect(page).toHaveURL(/\/week\?day=3$/);
  await expect(page.getByRole("tab", { name: /Thursday/ })).toHaveAttribute("aria-selected", "true");
  const panel = page.getByRole("tabpanel");
  await expect(panel.getByRole("link", { name: /Edit Physics, 13:00 to 14:30/ })).toBeVisible();
  await expect(page.getByText("Tomorrow at 13:00")).toBeVisible();
  await expect(page.getByText("Amphi 500").first()).toBeVisible();

  // Other days stay empty.
  await page.getByRole("tab", { name: /Wednesday/ }).click();
  await expect(panel.getByText("Nothing on this day")).toBeVisible();
});

test("3. generator: counts are right and no subject repeats on a day unless needed", async ({ page }) => {
  await skipSetup(page);
  await generate(page, "Maths, 4\nPhysics, 2\nEnglish, 1");
  await expect(page).toHaveURL(/\/week$/);
  const classes = await liveClasses(page);
  const count = (n: string) => classes.filter((c) => c.name === n).length;
  expect([count("Maths"), count("Physics"), count("English")]).toEqual([4, 2, 1]);
  for (let d = 0; d < 7; d++) {
    const names = classes.filter((c) => c.day === d).map((c) => c.name);
    expect(new Set(names).size).toBe(names.length);
  }
});

test("4. generator with a day too short shows an error", async ({ page }) => {
  await skipSetup(page);
  await generate(page, "Maths, 2", { dayEnd: "08:00" });
  await expect(page.getByRole("alert").filter({ hasText: "too short" })).toBeVisible();
  await expect(page).toHaveURL(/\/add/);
});

test("5. class reminder at 5 minutes fires once and not again that day", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-12-09T11:53:00Z") }); // 12:53 local, Wednesday
  await skipSetup(page);
  await page.goto("/settings");
  await page.getByRole("radio", { name: "5 min", exact: true }).click();
  await page.goto("/add?day=2");
  await page.getByLabel("Subject").fill("Physics");
  await page.getByLabel("Starts").fill("13:00");
  await page.getByLabel("Ends").fill("14:00");
  await page.getByRole("button", { name: "Add to Wednesday" }).click();
  await expect(page).toHaveURL(/\/week/);

  const alerts = page.getByRole("alert").filter({ hasText: /Physics in \d min/ });
  await expect(alerts).toHaveCount(0);
  await page.clock.fastForward("02:30"); // 12:55:30 → 5 min to go
  await expect(alerts).toHaveCount(1);
  await page.getByRole("button", { name: "Dismiss" }).click();

  await page.clock.fastForward("01:00");
  await page.reload();
  await page.clock.fastForward("00:45");
  await expect(page.getByRole("heading", { name: "My timetable" })).toBeVisible();
  await expect(alerts).toHaveCount(0);
  const sent = (await readStore<{ key: string }>(page, "meta")).filter((m) => m.key.startsWith("sent:class:"));
  expect(sent).toHaveLength(1);
});

test("6. deadline due in 50 min fires the 1 h reminder; due in 20 h fires the 24 h reminder", async ({ page }) => {
  await skipSetup(page);
  await page.goto("/deadlines");
  const add = async (title: string, date: string, time: string) => {
    await page.getByRole("button", { name: "Add", exact: true }).click();
    await page.getByLabel("What’s due?").fill(title);
    await page.getByLabel("Date", { exact: true }).fill(date);
    await page.getByLabel("Time", { exact: true }).fill(time);
    await page.getByRole("button", { name: "Add deadline" }).click();
  };
  await add("Problem set", "2026-12-09", "09:50"); // in 50 min
  await add("Lab report", "2026-12-10", "05:00"); // in 20 h
  await page.clock.fastForward("00:25");
  await expect(page.getByRole("alert").filter({ hasText: "Due within the hour: Problem set" })).toHaveCount(1);
  await expect(page.getByRole("alert").filter({ hasText: "Due tomorrow: Lab report" })).toHaveCount(1);
  await expect(page.getByRole("alert").filter({ hasText: "Due tomorrow: Problem set" })).toHaveCount(0);
  // Due within 24 h → warning style label.
  await expect(page.getByText("in 50 min")).toBeVisible();
});

test("7–9. study plan: weights, exams, no overlaps, weekends off, change my answers", async ({ page }) => {
  await skipSetup(page);
  await generate(page, "Maths, 3\nPhysics, 3\nEnglish, 2");
  await expect(page).toHaveURL(/\/week$/);
  const real = await liveClasses(page);

  await page.goto("/plan");
  await page.getByRole("link", { name: "Plan my study time" }).click();
  await page.getByRole("radiogroup", { name: "Maths comfort level" }).getByRole("radio", { name: "Struggling" }).click();
  await page.getByRole("radiogroup", { name: "Physics comfort level" }).getByRole("radio", { name: "Strong" }).click();
  await page.getByRole("button", { name: "Build my plan" }).click();
  await expect(page).toHaveURL(/\/plan$/);
  await expect(page.getByText(/sessions, \d+(\.\d)? h a week/)).toBeVisible();

  const sessions1 = (await liveClasses(page)).filter((c) => c.planId);

  // The plan also gives the week as a picture, ready to download.
  const pic = page.getByRole("img", { name: /^Your week as a timetable: \d+ classes and \d+ study sessions/ });
  await expect(pic).toBeVisible();
  expect(await pic.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(1600);
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: "Download image" }).click()]);
  expect(download.suggestedFilename()).toBe("my-timetable.png");
  const png = await download.createReadStream().then(async (s) => {
    const chunks: Buffer[] = [];
    for await (const c of s) chunks.push(c as Buffer);
    return Buffer.concat(chunks);
  });
  expect(png.subarray(1, 4).toString()).toBe("PNG");
  await download.saveAs("test-results/my-timetable.png");
  await pic.screenshot({ path: "test-results/plan_timetable_image.png" });

  const n =(list: typeof sessions1, s: string) => list.filter((c) => c.name === `Study: ${s}`).length;
  expect(n(sessions1, "Maths")).toBeGreaterThan(n(sessions1, "Physics")); // 7
  expect(sessions1.some((s) => s.day >= 5)).toBe(false); // 8
  for (const s of sessions1) {
    for (const c of real.filter((c) => c.day === s.day)) {
      expect(toMin(s.start) < toMin(c.end) && toMin(s.end) > toMin(c.start), `${s.name} overlaps ${c.name}`).toBe(false);
    }
  }

  // 9. Change my answers: pre-filled, and rebuilding replaces only the old plan's sessions.
  await page.getByRole("link", { name: "Change my answers" }).click();
  await expect(page.getByRole("radiogroup", { name: "Maths comfort level" }).getByRole("radio", { name: "Struggling" })).toHaveAttribute("aria-checked", "true");
  await expect(page.getByRole("radiogroup", { name: "Physics comfort level" }).getByRole("radio", { name: "Strong" })).toHaveAttribute("aria-checked", "true");
  await page.getByRole("button", { name: "Exam date for Physics" }).click();
  await page.getByLabel("Exam date for Physics").fill("2026-12-12"); // within 7 days
  await page.getByRole("heading", { name: /When do you concentrate/ }).click();
  await page.getByRole("button", { name: "Build my plan" }).click();
  await expect(page).toHaveURL(/\/plan$/);

  const after = await liveClasses(page);
  const sessions2 = after.filter((c) => c.planId);
  expect(after.filter((c) => !c.planId).map((c) => c.id).sort()).toEqual(real.map((c) => c.id).sort());
  expect(sessions2.some((s) => sessions1.some((o) => o.id === s.id))).toBe(false);
  expect(n(sessions2, "Physics")).toBeGreaterThan(n(sessions1, "Physics")); // 7: exam raises share
});

test("43. study plan in the parts of the day the student picked: only those, and they come back when changing answers", async ({ page }) => {
  await skipSetup(page);
  await generate(page, "Maths, 3\nPhysics, 3\nEnglish, 2");
  await expect(page).toHaveURL(/\/week$/);
  const real = await liveClasses(page);

  await page.goto("/plan/edit");
  await page.getByRole("radio", { name: /I’ll choose/ }).click();
  // Weekday evenings to start with. Nothing picked: asked to pick something.
  const part = (day: string, p: string) => page.getByRole("button", { name: `${day}: ${p}` });
  await expect(part("Monday", "Evening")).toHaveAttribute("aria-pressed", "true");
  await expect(part("Saturday", "Morning")).toHaveAttribute("aria-pressed", "false");
  for (const d of ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"]) await part(d, "Evening").click();
  await page.getByRole("button", { name: "Build my plan" }).click();
  await expect(page.getByRole("alert").filter({ hasText: /./ })).toHaveText("Pick at least one moment when you’re free.");
  // Monday morning and evening (not the afternoon), Tuesday evening, Saturday afternoon.
  await part("Monday", "Morning").click();
  await part("Monday", "Evening").click();
  await part("Tuesday", "Evening").click();
  await part("Saturday", "Afternoon").click();
  await page.screenshot({ path: "test-results/screens/plan_free_time.png", fullPage: true });
  await page.getByRole("button", { name: "Build my plan" }).click();
  await expect(page).toHaveURL(/\/plan$/);
  await expect(page.getByText("Mine")).toBeVisible();

  const windows: Record<number, [string, string][]> = { 0: [["06:00", "12:00"], ["17:00", "21:30"]], 1: [["17:00", "21:30"]], 5: [["12:00", "17:00"]] };
  const sessions = (await liveClasses(page)).filter((c) => c.planId);
  expect(sessions.length).toBeGreaterThan(0);
  for (const s of sessions) {
    const ws = windows[s.day];
    expect(ws, `session on day ${s.day}`).toBeTruthy();
    expect(ws!.some(([f, t]) => toMin(s.start) >= toMin(f) && toMin(s.end) <= toMin(t)), `${s.day} ${s.start}`).toBe(true);
    for (const c of real.filter((c) => c.day === s.day)) expect(toMin(s.start) < toMin(c.end) && toMin(s.end) > toMin(c.start)).toBe(false);
  }

  await page.getByRole("link", { name: "Change my answers" }).click();
  await expect(page.getByRole("radio", { name: /I’ll choose/ })).toHaveAttribute("aria-checked", "true");
  await expect(part("Monday", "Morning")).toHaveAttribute("aria-pressed", "true");
  await expect(part("Monday", "Afternoon")).toHaveAttribute("aria-pressed", "false");
  await expect(part("Saturday", "Afternoon")).toHaveAttribute("aria-pressed", "true");
  // Back to "Find my free time": the old way, with focus and weekends.
  await page.getByRole("radio", { name: /Find my free time/ }).click();
  await expect(page.getByRole("heading", { name: /When do you concentrate/ })).toBeVisible();
  await page.getByRole("button", { name: "Build my plan" }).click();
  await expect(page).toHaveURL(/\/plan$/);
  await expect(page.getByText("Mine")).toHaveCount(0);
});

test("48. Week: the student says when they're free; free time and the study plan follow, also on days without classes", async ({ page }) => {
  await page.clock.install({ time: WED_0900 });
  await skipSetup(page);
  await generate(page, "Maths, 3\nPhysics, 3\nEnglish, 2");
  await expect(page).toHaveURL(/\/week$/);

  const free = page.getByRole("group", { name: "When are you free on Wednesday?" });
  const part = (p: string) => free.getByRole("button", { name: new RegExp(`^${p}`) });
  // Not said yet: the whole day counts, 08:00–20:00 between classes.
  for (const p of ["Morning", "Afternoon", "Evening"]) await expect(part(p)).toHaveAttribute("aria-pressed", "true");
  const gaps = page.getByRole("button", { name: /^Add a study block at/ });
  const before = await gaps.count();
  expect(before).toBeGreaterThan(0);

  // Busy in the morning and afternoon: only the evening is left, up to 21:30.
  await part("Morning").click();
  await part("Afternoon").click();
  await expect(part("Morning")).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator("strong", { hasText: "17:00–21:30" })).toBeVisible();
  for (const name of await gaps.evaluateAll((els) => els.map((e) => e.getAttribute("aria-label") ?? ""))) {
    expect(Number(name.slice(-5, -3))).toBeGreaterThanOrEqual(17);
  }
  await page.screenshot({ path: "test-results/screens/week_free_time.png", fullPage: true });

  // Sunday has no classes: free time is still offered, and nothing chosen means none.
  await page.getByRole("tab", { name: /^Sunday/ }).click();
  const sunday = page.getByRole("group", { name: "When are you free on Sunday?" });
  await expect(sunday.getByRole("button", { name: /^Afternoon/ })).toHaveAttribute("aria-pressed", "true");
  await expect(gaps.first()).toBeVisible();
  for (const p of ["Morning", "Afternoon", "Evening"]) await sunday.getByRole("button", { name: new RegExp(`^${p}`) }).click();
  await expect(gaps).toHaveCount(0);

  // The study plan's questions start from the same choice.
  await page.goto("/plan/edit");
  await expect(page.getByRole("radio", { name: /I’ll choose/ })).toHaveAttribute("aria-checked", "true");
  await expect(page.getByRole("button", { name: "Wednesday: Evening" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: "Wednesday: Morning" })).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByRole("button", { name: "Sunday: Morning" })).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByRole("button", { name: "Monday: Afternoon" })).toHaveAttribute("aria-pressed", "true");
});
