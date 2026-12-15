/**
 * M2 "done when" (§16) against the real Appwrite project:
 *  - edits on the phone appear on the laptop within one sync (and back),
 *  - offline edits upload when back online,
 *  - one user cannot read another's records.
 *
 * Two test users (email + password, test-only) are kept in e2e-live/.users.json (git-ignored)
 * and created on the first run. The app's own sign-in is Google / magic link; here the browser
 * gets its session the same way the Appwrite SDK stores one, then the app's sync takes over.
 * Every run tags its data with a run id, so leftovers from earlier runs don't matter.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { expect, test, type Browser, type Page, type TestInfo } from "@playwright/test";
import { readStore, skipSetup } from "../e2e/helpers";

const E = process.env.NEXT_PUBLIC_APPWRITE_ENDPOINT!;
const P = process.env.NEXT_PUBLIC_APPWRITE_PROJECT_ID!;
const USERS = new URL("./.users.json", import.meta.url);

type Creds = { email: string; password: string };

async function users(): Promise<{ a: Creds; b: Creds }> {
  if (existsSync(USERS)) return JSON.parse(readFileSync(USERS, "utf8"));
  const make = async (tag: string): Promise<Creds> => {
    const email = `tt-e2e-${randomUUID().slice(0, 8)}-${tag}@example.com`;
    const password = randomUUID();
    const r = await fetch(`${E}/account`, {
      method: "POST",
      headers: { "X-Appwrite-Project": P, "Content-Type": "application/json" },
      body: JSON.stringify({ userId: "unique()", email, password, name: `E2E ${tag}` }),
    });
    if (r.status !== 201) throw new Error(`creating test user: ${r.status} ${await r.text()}`);
    return { email, password };
  };
  const u = { a: await make("a"), b: await make("b") };
  writeFileSync(USERS, JSON.stringify(u, null, 2) + "\n");
  return u;
}

/** A fresh "device": its own browser context, so its own IndexedDB, service worker and session. */
async function device(browser: Browser, info: TestInfo): Promise<Page> {
  const { baseURL, viewport, timezoneId, locale } = info.project.use;
  const ctx = await browser.newContext({ baseURL, viewport, timezoneId, locale });
  return ctx.newPage();
}

const accountSection = (page: Page) => page.locator("section", { has: page.getByRole("heading", { name: "Account" }) });

/** Session as the SDK keeps one (fallback cookie), and the app's "account" record, as sign-in leaves them. */
async function signIn(page: Page, who: Creds) {
  await page.goto("/profile");
  await expect(accountSection(page).getByRole("button", { name: "Continue with Google" })).toBeVisible();
  await page.evaluate(
    async ({ E, P, who }) => {
      const r = await fetch(`${E}/account/sessions/email`, {
        method: "POST",
        credentials: "include",
        headers: { "X-Appwrite-Project": P, "Content-Type": "application/json" },
        body: JSON.stringify(who),
      });
      if (!r.ok) throw new Error(`session: ${r.status} ${await r.text()}`);
      const fallback = r.headers.get("X-Fallback-Cookies");
      if (fallback) localStorage.setItem("cookieFallback", fallback);
      const s = (await r.json()) as { userId: string };
      await new Promise<void>((resolve, reject) => {
        const open = indexedDB.open("timetable");
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const tx = open.result.transaction("meta", "readwrite");
          tx.objectStore("meta").put({ key: "account", value: { userId: s.userId, email: who.email, name: "" } });
          tx.oncomplete = () => (open.result.close(), resolve());
          tx.onerror = () => reject(tx.error);
        };
      });
    },
    { E, P, who },
  );
  await page.reload();
  await expect(accountSection(page).getByText(who.email)).toBeVisible();
}

/** Profile → Sync now, then wait for "All changes saved". */
async function syncNow(page: Page) {
  if (!page.url().endsWith("/profile")) await page.goto("/profile");
  const acc = accountSection(page);
  await acc.getByRole("button", { name: "Sync now" }).click();
  await expect(acc.getByRole("button", { name: "Sync now" })).toBeEnabled({ timeout: 30_000 });
  await expect(acc.getByRole("status")).toHaveText(/All changes saved to your account/, { timeout: 30_000 });
}

async function addClass(page: Page, name: string, room: string) {
  await page.goto("/add");
  await page.getByLabel("Subject").fill(name);
  await page.getByRole("radio", { name: "Thursday" }).click();
  await page.getByLabel("Starts").fill("06:00");
  await page.getByLabel("Ends").fill("06:30");
  await page.getByLabel("Room").fill(room);
  await page.getByRole("button", { name: /Add to Thursday|Save anyway/ }).click();
  // Earlier runs left classes at the same time: the overlap warning asks once more.
  if (await page.getByRole("button", { name: "Save anyway" }).isVisible().catch(() => false)) await page.getByRole("button", { name: "Save anyway" }).click();
  await expect(page).toHaveURL(/\/week/);
}

async function addDeadline(page: Page, title: string) {
  await page.goto("/deadlines");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await page.getByLabel("What’s due?").fill(title);
  await page.getByRole("button", { name: "Add deadline" }).click();
  await expect(page.getByText(title, { exact: true })).toBeVisible();
}

const classNamed = async (page: Page, name: string) =>
  (await readStore<{ name: string; room: string; userId: string; deletedAt: number | null }>(page, "classes")).find((c) => c.name === name && c.deletedAt === null);
const taskTitled = async (page: Page, title: string) => (await readStore<{ title: string }>(page, "tasks")).find((t) => t.title === title);

test("M2: phone → laptop and back within one sync each; offline edits upload when back online", async ({ browser }, info) => {
  const { a } = await users();
  const run = Date.now().toString(36);

  // Phone: used signed out first (the usual path), then signs in.
  const phone = await device(browser, info);
  await skipSetup(phone);
  await addClass(phone, `Chemistry ${run}`, "Lab 1");
  await signIn(phone, a);
  await syncNow(phone);
  expect((await classNamed(phone, `Chemistry ${run}`))?.userId).not.toBe("");

  // Laptop: a new device, same account. One sync brings the phone's class.
  const laptop = await device(browser, info);
  await signIn(laptop, a);
  await syncNow(laptop);
  expect(await classNamed(laptop, `Chemistry ${run}`)).toBeTruthy();
  await laptop.goto("/week?day=3");
  await expect(laptop.getByRole("tabpanel").getByRole("link", { name: new RegExp(`Edit Chemistry ${run}`) })).toBeVisible();

  // Laptop edits the room; one sync on each side and the phone has it.
  await laptop.getByRole("tabpanel").getByRole("link", { name: new RegExp(`Edit Chemistry ${run}`) }).click();
  await laptop.getByLabel("Room").fill("Lab 2");
  await laptop.getByRole("button", { name: /Save changes|Save anyway/ }).click();
  if (await laptop.getByRole("button", { name: "Save anyway" }).isVisible().catch(() => false)) await laptop.getByRole("button", { name: "Save anyway" }).click();
  await expect(laptop).toHaveURL(/\/week/);
  await syncNow(laptop);
  await syncNow(phone);
  expect((await classNamed(phone, `Chemistry ${run}`))?.room).toBe("Lab 2");

  // Phone goes offline and adds a deadline: it waits in the queue…
  await phone.context().setOffline(true);
  await addDeadline(phone, `Essay ${run}`);
  await phone.goto("/profile");
  await expect(accountSection(phone).getByRole("status")).toHaveText(/Offline\. 1 change will upload when you’re back online\./);
  // …and uploads by itself when the connection comes back (the "online" trigger, no button).
  await phone.context().setOffline(false);
  await expect(accountSection(phone).getByRole("status")).toHaveText(/All changes saved to your account/, { timeout: 30_000 });

  await syncNow(laptop);
  expect(await taskTitled(laptop, `Essay ${run}`)).toBeTruthy();
});

test("M2: one user cannot read another user's records", async ({ browser }, info) => {
  const { a, b } = await users();
  const run = Date.now().toString(36);

  const devA = await device(browser, info);
  await skipSetup(devA);
  await signIn(devA, a);
  await addClass(devA, `Private ${run}`, "A only");
  await syncNow(devA);

  // B on a fresh device: a full pull brings none of A's records.
  const devB = await device(browser, info);
  await signIn(devB, b);
  await syncNow(devB);
  expect(await classNamed(devB, `Private ${run}`)).toBeUndefined();
  const bId = (await readStore<{ key: string; value: { userId: string } }>(devB, "meta")).find((m) => m.key === "account")!.value.userId;
  const leaked = (await readStore<{ userId: string }>(devB, "classes")).filter((c) => c.userId !== "" && c.userId !== bId);
  expect(leaked).toEqual([]);

  // Asking the server directly for A's rows as B: nothing comes back.
  const aId = (await readStore<{ key: string; value: { userId: string } }>(devA, "meta")).find((m) => m.key === "account")!.value.userId;
  const res = await devB.evaluate(
    async ({ E, P, aId }) => {
      const q = encodeURIComponent(JSON.stringify({ method: "equal", attribute: "userId", values: [aId] }));
      const r = await fetch(`${E}/tablesdb/timetable/tables/classes/rows?queries[]=${q}`, {
        credentials: "include",
        headers: { "X-Appwrite-Project": P, "X-Fallback-Cookies": localStorage.getItem("cookieFallback") ?? "" },
      });
      return { status: r.status, rows: ((await r.json()) as { rows?: unknown[] }).rows?.length };
    },
    { E, P, aId },
  );
  expect(res).toEqual({ status: 200, rows: 0 });
});
