import { expect, type Page } from "@playwright/test";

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
