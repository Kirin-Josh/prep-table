/** Not in a "use client" file: the server would get a stand-in for the script instead of its text, and neither start-up script would run. */
export const THEME_KEY = "theme";

/** Runs before paint (inlined in <head>) so there is no flash of the wrong theme. */
export const themeBootScript = `(function(){try{var t=localStorage.getItem("${THEME_KEY}")||"system";var d=t==="dark"||(t==="system"&&matchMedia("(prefers-color-scheme: dark)").matches);document.documentElement.dataset.theme=d?"dark":"light"}catch(e){}})()`;

/**
 * Light or dark. A profile still on "system" (nobody has chosen yet) takes the phone's look the first time;
 * ThemeSync then keeps that on this device, so it no longer changes with the phone.
 */
export function resolveTheme(pref: string): "light" | "dark" {
  if (pref === "light" || pref === "dark") return pref;
  try {
    const kept = localStorage.getItem(THEME_KEY);
    if (kept === "light" || kept === "dark") return kept;
  } catch {}
  return matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}
