import { expect, test, type Page } from "@playwright/test";
import { readStore, signIn, skipSetup, WED_0900 } from "./helpers";

const DAY = 86_400_000;

/** Answers the billing function in turn: `start` first, then one answer per `check`. */
async function mockBilling(page: Page, checks: object[], start: { status: number; body: object } = { status: 200, body: { reference: "pt_1", status: "pending" } }) {
  const sent: Record<string, unknown>[] = [];
  await page.route(/\.appwrite\.io\/v1\//, async (route) => {
    const req = route.request();
    const { pathname } = new URL(req.url());
    if (pathname.endsWith("/functions/billing/executions") && req.method() === "POST") {
      const asked = JSON.parse(JSON.parse(req.postData() ?? "{}").body) as Record<string, unknown>;
      sent.push(asked);
      const answer = asked.action === "start" ? start : { status: 200, body: checks.shift() ?? { status: "pending" } };
      // Sync executions give the function's answer back.
      return route.fulfill({ json: { $id: "ex", status: "completed", responseStatusCode: answer.status, responseBody: JSON.stringify(answer.body) } });
    }
    if (pathname.endsWith("/account")) return route.fulfill({ json: { $id: "u1", email: "student@example.com", name: "Amina" } });
    return route.fulfill({ json: { total: 0, rows: [] } });
  });
  return sent;
}

test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: WED_0900 });
});

test("40. (Plus) Mobile Money checkout: choose, enter a number, approve on the phone, Plus is on", async ({ page }) => {
  const until = WED_0900.getTime() + 30 * DAY;
  const sent = await mockBilling(page, [{ status: "pending" }, { status: "paid", plusUntil: until }]);
  await skipSetup(page);
  await signIn(page);
  // During launch, checkout is shown only for testing.
  await page.goto("/plus");
  await expect(page.getByText("During launch, every student has Plus for free")).toBeVisible();
  await page.goto("/plus?test=1");
  await expect(page.getByRole("heading", { name: "Preptablo Plus" })).toBeVisible();

  const choose = page.getByRole("radiogroup", { name: "Choose" });
  await expect(choose.getByRole("radio", { name: /1 month\s*2,000 F/ })).toHaveAttribute("aria-checked", "true");
  await expect(choose.getByRole("radio", { name: /1 week\s*700 F/ })).toBeVisible();
  await expect(choose.getByRole("radio", { name: /Exam pass\s*2,500 F/ })).toBeVisible();

  const phone = page.getByLabel("Mobile Money number");
  await phone.fill("12345");
  await page.getByRole("button", { name: "Pay 2,000 F" }).click();
  await expect(page.getByRole("alert").filter({ hasText: /./ })).toHaveText(/Enter a Cameroonian mobile number/);
  expect(sent).toEqual([]);

  // The network follows the number.
  await phone.fill("690 00 00 00");
  await expect(page.getByRole("radio", { name: "Orange Money" })).toHaveAttribute("aria-checked", "true");
  await phone.fill("6 70 00 00 00");
  await expect(page.getByRole("radio", { name: "MTN MoMo" })).toHaveAttribute("aria-checked", "true");
  await page.screenshot({ path: "test-results/screens/plus_checkout.png", fullPage: true });
  await page.getByRole("button", { name: "Pay 2,000 F" }).click();

  await expect(page.getByRole("heading", { name: "Approve on your phone" })).toBeVisible();
  await expect(page.getByText("Dial *126#")).toBeVisible();
  expect(sent).toEqual([{ action: "start", product: "month", operator: "mtn", phone: "6 70 00 00 00" }]);
  await page.screenshot({ path: "test-results/screens/plus_waiting.png" });

  await page.clock.runFor(4_000);
  await page.clock.runFor(4_000);
  await expect(page.getByRole("heading", { name: "Plus is on" })).toBeVisible();
  await expect(page.getByText("You have Plus until 8 January 2027.")).toHaveCount(2);
  expect(sent.slice(1)).toEqual([
    { action: "check", reference: "pt_1" },
    { action: "check", reference: "pt_1" },
  ]);
  expect((await readStore<{ key: string; value: unknown }>(page, "meta")).find((m) => m.key === "plus")?.value).toEqual({ userId: "u1", until });
  await page.screenshot({ path: "test-results/screens/plus_paid.png" });

  await page.goto("/profile");
  await expect(page.getByRole("link", { name: /Preptablo Plus\s*Until 8 January/ })).toBeVisible();
});

test("41. (Plus) a payment turned down says no money was taken; one still waiting is picked up again later", async ({ page }) => {
  await mockBilling(page, [{ status: "failed" }]);
  await skipSetup(page);
  await signIn(page);
  await page.goto("/plus?test=1");
  await page.getByRole("radio", { name: /1 week/ }).click();
  await page.getByLabel("Mobile Money number").fill("690000000");
  await page.getByRole("button", { name: "Pay 700 F" }).click();
  await expect(page.getByText("Dial #150*50#")).toBeVisible();
  await page.clock.runFor(4_000);
  await expect(page.getByText("The payment didn’t go through, and no money was taken.")).toBeVisible();

  // Turned down at the start: says whether it's the network, the number, or on our side.
  for (const [error, text] of [["network", /isn’t on the network you picked/], ["number", /can’t receive Mobile Money/], ["provider", /couldn’t start on our side/]] as const) {
    await page.unrouteAll({ behavior: "ignoreErrors" });
    await mockBilling(page, [], { status: error === "provider" ? 502 : 400, body: { error } });
    await page.getByRole("button", { name: "Pay 700 F" }).click();
    await expect(page.getByRole("alert").filter({ hasText: /./ })).toHaveText(text);
  }

  // Leaving while waiting: back on the page, it carries on, then says so after 3 minutes.
  await page.unrouteAll({ behavior: "ignoreErrors" });
  await mockBilling(page, []);
  await page.getByRole("button", { name: "Pay 700 F" }).click();
  await expect(page.getByRole("heading", { name: "Approve on your phone" })).toBeVisible();
  await page.goto("/week");
  await page.goto("/plus?test=1");
  await expect(page.getByRole("heading", { name: "Approve on your phone" })).toBeVisible();
  await page.clock.runFor(3 * 60_000 + 5_000);
  await expect(page.getByText("No confirmation yet.")).toBeVisible();
  await page.getByRole("button", { name: "Start again" }).click();
  await expect(page.getByRole("button", { name: "Pay 2,000 F" })).toBeVisible();
});

test("42. (Plus) signed out, /plus asks to sign in first", async ({ page }) => {
  await skipSetup(page);
  await page.goto("/plus?test=1");
  await expect(page.getByRole("heading", { name: "Sign in to buy Plus" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Continue with Google" })).toBeVisible();
});
