/** Not in a "use client" file: the server would get a stand-in for the script instead of its text, and neither start-up script would run. */
export const THEME_KEY = "theme";

/** Runs before paint (inlined in <head>) so there is no flash of the wrong theme. Light unless dark was chosen. */
export const themeBootScript = `(function(){try{var t=localStorage.getItem("${THEME_KEY}");document.documentElement.dataset.theme=t==="dark"?"dark":"light"}catch(e){}})()`;

/** Light or dark. A profile still on "system" (nobody has chosen yet) is light, whatever the phone's look. */
export function resolveTheme(pref: string): "light" | "dark" {
  return pref === "dark" ? "dark" : "light";
}
