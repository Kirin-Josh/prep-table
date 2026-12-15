import { AI_LIMITS, type AiFeature } from "@timetable/core";
import { expect, type Page, type Route } from "@playwright/test";

/** Whether the app was built with the Plus features open. */
export const PLUS = process.env.NEXT_PUBLIC_PLUS_FOR_ALL === "1";
export const limitOf = (feature: AiFeature) => AI_LIMITS[feature][PLUS ? "plus" : "free"];

/** Wed 9 Dec 2026, 09:00 in Africa/Douala (UTC+1). Day index 2. */
export const WED_0900 = new Date("2026-12-09T08:00:00Z");

/** Reads every record of a Dexie table straight from IndexedDB. */
export async function readStore<T = Record<string, unknown>>(page: Page, store: string): Promise<T[]> {
  return page.evaluate(
    (name) =>
      new Promise<T[]>((resolve, reject) => {
        const open = indexedDB.open("timetable");
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const req = db.transaction(name, "readonly").objectStore(name).getAll();
          req.onsuccess = () => {
            resolve(req.result as T[]);
            db.close();
          };
          req.onerror = () => reject(req.error);
        };
      }),
    store,
  );
}

/** Addresses on other servers that the service worker kept a copy of. There must be none (account, rows, AI answers). */
export const cachedElsewhere = (page: Page) =>
  page.evaluate(async () => {
    const urls: string[] = [];
    for (const name of await caches.keys()) for (const r of await (await caches.open(name)).keys()) urls.push(r.url);
    return urls.filter((u) => !u.startsWith(location.origin));
  });

export interface DbClass {
  id: string;
  name: string;
  day: number;
  start: string;
  end: string;
  planId: string | null;
  deletedAt: number | null;
}

export const liveClasses = async (page: Page) => (await readStore<DbClass>(page, "classes")).filter((c) => c.deletedAt === null);

export async function skipSetup(page: Page) {
  await page.goto("/");
  await expect(page).toHaveURL(/\/setup$/);
  await page.getByRole("button", { name: "Skip setup" }).click();
  await expect(page).toHaveURL(/\/week$/);
  await expect(page.getByRole("heading", { name: "My timetable" })).toBeVisible();
}

/** Generates a week through the "Generate my week" tab. */
export async function generate(page: Page, subjects: string, opts: { dayEnd?: string } = {}) {
  await page.goto("/add?tab=generate");
  await page.getByLabel("Subjects, one per line").fill(subjects);
  if (opts.dayEnd) await page.getByLabel("Day ends").fill(opts.dayEnd);
  await page.getByRole("button", { name: "Generate timetable" }).click();
}

export const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

/**
 * Answers like Appwrite's background executions: no response body, "failed" for any 5xx, and the answer
 * waiting in a row of ai_cache. Returns true when it handled the request; puts what was asked in `sent`.
 */
export async function fulfilGateway(route: Route, answer: { status: number; body: object }, sent: Record<string, any>[]): Promise<boolean> {
  const req = route.request();
  const { pathname } = new URL(req.url());
  if (pathname.endsWith("/functions/ai-gateway/executions") && req.method() === "POST") {
    const { replyId, ...asked } = JSON.parse(JSON.parse(req.postData() ?? "{}").body);
    expect(replyId).toMatch(/^[a-z0-9]{16,34}$/i);
    sent.push(asked);
    await route.fulfill({ json: { $id: "ex1", status: answer.status >= 500 ? "failed" : "completed", responseStatusCode: answer.status, responseBody: "" } });
    return true;
  }
  if (/\/tables\/ai_cache\/rows\/r_[a-z0-9]+$/i.test(pathname)) {
    await (req.method() === "DELETE" ? route.fulfill({ status: 204 }) : route.fulfill({ json: { $id: "r", result: JSON.stringify(answer) } }));
    return true;
  }
  return false;
}

/** Signed in as far as the app is concerned (the account record sync keeps in Dexie). `adult`: the age answer (null: not asked yet). */
export async function signIn(page: Page, adult: boolean | null = true) {
  // Wait for the app to create its database first; opening it earlier would create an empty one.
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.evaluate(
    (adult) =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open("timetable");
        open.onsuccess = () => {
          let tx: IDBTransaction;
          try {
            tx = open.result.transaction("meta", "readwrite");
          } catch (e) {
            open.result.close();
            return reject(e);
          }
          tx.objectStore("meta").put({ key: "account", value: { userId: "u1", email: "student@example.com", name: "Amina" } });
          if (adult !== null) tx.objectStore("meta").put({ key: "age", value: { userId: "u1", adult } });
          tx.oncomplete = () => {
            open.result.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
        open.onerror = () => reject(open.error);
      }),
    adult,
  );
}
