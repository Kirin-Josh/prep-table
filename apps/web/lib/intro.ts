/** The short tour of the app's buttons (components/Intro.tsx), shown once per device. */
const KEY = "intro";

export function introSeen(): boolean {
  try {
    return localStorage.getItem(KEY) === "done";
  } catch {
    return true; // Nothing can be remembered, so it would come back on every visit.
  }
}

export function setIntroSeen(seen: boolean): void {
  try {
    if (seen) localStorage.setItem(KEY, "done");
    else localStorage.removeItem(KEY);
  } catch {}
}
