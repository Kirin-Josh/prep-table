/** Not in a "use client" file, like lib/theme.ts: the server needs the script's text. */
export const OLD_HOST = "preptable.appwrite.network";
export const NEW_ORIGIN = "https://app.preptablo.com";

/**
 * The app moved from preptable.appwrite.network to app.preptablo.com: the old address sends every page to the same
 * page there, before anything else runs. What a student kept in the browser stays at the old address (the browser keeps
 * it per address); signing in on the new one brings back what was synced.
 */
export const movedBootScript = `(function(){if(location.hostname==="${OLD_HOST}")location.replace("${NEW_ORIGIN}"+location.pathname+location.search+location.hash)})()`;
