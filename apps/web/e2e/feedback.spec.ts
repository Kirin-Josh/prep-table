import { expect, test } from "@playwright/test";
import { generate, signIn, skipSetup, WED_0900 } from "./helpers";

test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: WED_0900 });
});

test("46. feedback: from the chat bubble, with screenshots; a failed send keeps the message and doesn't send it twice", async ({ page }) => {
  const files: string[] = [];
  const rows: { rowId: string; data: Record<string, unknown>; permissions: string[] }[] = [];
  let down = true;
  await page.route(/\.appwrite\.io\/v1\//, async (route) => {
    const req = route.request();
    const { pathname } = new URL(req.url());
    if (pathname.endsWith("/storage/buckets/feedback/files") && req.method() === "POST") {
      const body = req.postDataBuffer()!.toString("latin1");
      const id = /name="fileId"\r\n\r\n([^\r]+)/.exec(body)![1]!;
      expect(body).toContain("image/jpeg");
      if (files.includes(id)) return route.fulfill({ status: 409, json: { code: 409, type: "storage_file_already_exists", message: "exists" } });
      files.push(id);
      return route.fulfill({ status: 201, json: { $id: id } });
    }
    if (pathname.endsWith("/tables/feedback/rows") && req.method() === "POST") {
      if (down) return route.fulfill({ status: 500, json: { code: 500, type: "general_unknown", message: "down" } });
      rows.push(req.postDataJSON());
      return route.fulfill({ status: 201, json: { $id: "x" } });
    }
    if (pathname.endsWith("/account")) return route.fulfill({ json: { $id: "u1", email: "student@example.com", name: "Amina" } });
    return route.fulfill({ json: { total: 0, rows: [] } });
  });
  await skipSetup(page);
  await signIn(page);
  await page.goto("/profile");
  const bubble = page.getByRole("button", { name: "Send feedback" });
  const sheet = page.getByRole("dialog", { name: "Send feedback" });
  await bubble.click();
  await expect(page.getByLabel("What’s wrong?")).toBeFocused();

  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(page.getByText("Write a few words first.")).toBeVisible();
  await page.getByLabel("What’s wrong?").fill("The week is hard to read");

  const shot = { name: "shot.png", mimeType: "image/png", buffer: await page.screenshot() };
  const picker = page.locator("input[type=file]");
  await picker.setInputFiles({ name: "bad.png", mimeType: "image/png", buffer: Buffer.from("not a picture") });
  await expect(page.getByText(/That picture couldn’t be opened/)).toBeVisible();
  // Four chosen: three are kept, and there is no room to add more.
  await picker.setInputFiles([shot, shot, shot, shot]);
  await expect(page.getByRole("img", { name: /^Screenshot/ })).toHaveCount(3);
  await expect(page.getByRole("button", { name: "Add", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Remove screenshot 3" }).click();
  await expect(page.getByRole("img", { name: /^Screenshot/ })).toHaveCount(2);
  await page.screenshot({ path: "test-results/screens/feedback.png", fullPage: true });

  // Closed, then opened on another screen: the draft is still there.
  await sheet.getByRole("button", { name: "Close" }).click();
  await expect(sheet).toBeHidden();
  await page.getByRole("link", { name: "Study plan" }).click();
  await expect(page).toHaveURL(/\/plan$/);
  await bubble.click();
  await expect(page.getByRole("img", { name: /^Screenshot/ })).toHaveCount(2);

  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(page.getByText(/It couldn’t be sent/)).toBeVisible();
  await expect(page.getByLabel("What’s wrong?")).toHaveValue("The week is hard to read");
  down = false;
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Thank you!" })).toBeVisible();

  expect(files).toHaveLength(2);
  expect(rows).toHaveLength(1);
  expect(rows[0]!.data).toMatchObject({ userId: "u1", kind: "problem", message: "The week is hard to read", locale: "en", screenshots: files });
  expect(rows[0]!.permissions).toEqual([]);

  await page.getByRole("button", { name: "Send something else" }).click();
  await expect(page.getByLabel("What’s wrong?")).toHaveValue("");
});

test("47. feedback: signed out, offers to sign in or to write an email", async ({ page }) => {
  await skipSetup(page);
  await page.goto("/profile"); // has its own sign-in form too
  await page.getByRole("button", { name: "Send feedback" }).click();
  const sheet = page.getByRole("dialog", { name: "Send feedback" });
  await sheet.getByText("Email", { exact: true }).click();
  await expect(sheet.getByRole("textbox", { name: "Email" })).toBeFocused();
  await expect(page.getByRole("heading", { name: "Sign in to send feedback" })).toBeVisible();
  await expect(page.getByRole("link", { name: "getpreptable@gmail.com" })).toHaveAttribute("href", "mailto:getpreptable@gmail.com");
});

test("49. the chat bubble is on every screen, and scrolling to the end leaves every button clear of it", async ({ page }) => {
  await page.goto("/setup");
  const bubble = page.getByRole("button", { name: "Send feedback" });
  await expect(bubble).toBeVisible();
  await skipSetup(page);
  await generate(page, "Maths, 3\nPhysics, 3\nEnglish, 2");
  await expect(page).toHaveURL(/\/week$/);
  for (const route of ["/week", "/add", "/plan", "/plan/edit", "/exam/new", "/deadlines", "/settings", "/profile", "/notes", "/plus", "/setup"]) {
    await page.goto(route);
    await expect(page.locator("main")).toBeVisible();
    await expect(bubble).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    const covered = await bubble.evaluate((b) => {
      const r = b.getBoundingClientRect();
      return [...document.querySelectorAll<HTMLElement>("a, button, input, select, textarea")]
        .filter((e) => e !== b && !e.closest("dialog"))
        .filter((e) => {
          const x = e.getBoundingClientRect();
          return x.width > 1 && x.left < r.right && x.right > r.left && x.top < r.bottom && x.bottom > r.top;
        })
        .map((e) => e.getAttribute("aria-label") ?? e.textContent);
    });
    expect(covered, route).toEqual([]);
  }
});

test("50. setup: the subject field is ready to type in, also after adding one or forgetting them", async ({ page }) => {
  await page.goto("/setup");
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: /Answer a few questions/ }).click();
  const subject = (n: number) => page.getByRole("textbox", { name: `Subject ${n}` });
  await expect(subject(1)).toBeFocused();
  await page.getByRole("button", { name: "Next" }).click();
  await expect(page.getByText("Add at least one subject.")).toBeVisible();
  await expect(subject(1)).toBeFocused();
  await page.screenshot({ path: "test-results/screens/setup_subjects.png" });
  await page.keyboard.type("Maths");
  await page.getByRole("button", { name: "+ Add a subject" }).click();
  await expect(subject(2)).toBeFocused();
});
