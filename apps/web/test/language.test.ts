import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";
import en from "../messages/en.json";
import fr from "../messages/fr.json";
import { cap, dayNames } from "../lib/time";

type Tree = { [k: string]: string | Tree };
const flat = (t: Tree, pre = ""): [string, string][] => Object.entries(t).flatMap(([k, v]) => (typeof v === "string" ? [[pre + k, v] as [string, string]] : flat(v, `${pre}${k}.`)));
const EN = flat(en);
const FR = new Map(flat(fr));
/** Names of the values a text takes; words inside a plural branch ("{items}") are not followed by , or used in both. */
const values = (s: string) => [...new Set([...s.matchAll(/\{(\w+), (?:plural|select)|(?<![\w}] )\{(\w+)\}/g)].map((m) => m[1] ?? m[2]!))];

describe("French texts", () => {
  it("cover exactly the English ones", () => {
    expect([...FR.keys()].sort()).toEqual(EN.map(([k]) => k).sort());
    expect([...FR].filter(([, v]) => !v.trim())).toEqual([]);
  });

  it("can be filled in with the same values, for none, one and many", () => {
    const errors: string[] = [];
    for (const [key, text] of EN) {
      const names = new Set([...values(text), ...[...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]!)]);
      for (const n of [0, 1, 5]) {
        const args = Object.fromEntries([...names].map((name) => [name, n]));
        const t = createTranslator({ locale: "fr", messages: fr as never, timeZone: "UTC", onError: (e) => errors.push(`${key}: ${e.message}`) }) as unknown as (k: string, a: object) => string;
        const out = t(key, args);
        // A # left over is an unfilled plural; the Mobile Money codes (*126#, #150*50#) are meant.
        if (/[{}]/.test(out) || /#/.test(out.replace(/[*#\d]+#/g, ""))) errors.push(`${key}: ${out}`);
      }
    }
    expect(errors).toEqual([]);
  });

  it("use curly apostrophes: a straight one is an escape sign in these texts", () => {
    expect([...FR].filter(([, v]) => v.includes("'"))).toEqual([]);
  });
});

it("writes French day names without dots, with a capital where one is needed", () => {
  expect(dayNames("fr", "short")).toEqual(["lun", "mar", "mer", "jeu", "ven", "sam", "dim"]);
  expect(cap(dayNames("fr")[0]!)).toBe("Lundi");
});
