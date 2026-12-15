import { APP_URL, type Lang } from "@/lib/site";
import { textOf } from "@/lib/text";
import { LangSwitch } from "./LangSwitch";

export function Header({ lang }: { lang: Lang }) {
  const t = textOf(lang);
  return (
    <header>
      <div className="wrap">
        <a href="#top" aria-label="Preptable">
          <svg className="lg-full" aria-hidden="true">
            <use href="#logo" />
          </svg>
          <svg className="lg-sym" aria-hidden="true">
            <use href="#sym" />
          </svg>
        </a>
        <LangSwitch lang={lang} label={t.language} />
        <a className="btn" href={APP_URL}>
          {t.tryShort}
        </a>
      </div>
    </header>
  );
}
