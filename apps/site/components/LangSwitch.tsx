"use client";
import { LANG_KEY, pathOf, type Lang } from "@/lib/site";

/** Plain links, so it works before any script loads; the click only remembers the choice for the next visit. */
export function LangSwitch({ lang, label }: { lang: Lang; label: string }) {
  return (
    <div className="sw" role="group" aria-label={label}>
      {(["en", "fr"] as const).map((l) => (
        <a
          key={l}
          href={pathOf(l)}
          lang={l}
          hrefLang={l}
          aria-label={l === "en" ? "English" : "Français"}
          aria-current={l === lang ? "page" : undefined}
          onClick={() => {
            try {
              localStorage.setItem(LANG_KEY, l);
            } catch {}
          }}
        >
          {l.toUpperCase()}
        </a>
      ))}
    </div>
  );
}
