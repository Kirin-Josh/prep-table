import { APP_URL, type Lang } from "@/lib/site";
import { textOf } from "@/lib/text";
import { HeaderMenu } from "./HeaderMenu";
import { LangSwitch } from "./LangSwitch";

export function Header({ lang }: { lang: Lang }) {
  const t = textOf(lang);
  return (
    <header>
      <div className="wrap">
        <a href="#top" aria-label="Preptablo">
          <svg className="lg-full" aria-hidden="true">
            <use href="#logo" />
          </svg>
          <svg className="lg-sym" aria-hidden="true">
            <use href="#sym" />
          </svg>
        </a>
        <nav className="links" aria-label={t.footer.label}>
          <ul>
            {t.footer.links.map(([href, label]) => (
              <li key={href}>
                <a href={href}>{label}</a>
              </li>
            ))}
          </ul>
        </nav>
        <LangSwitch lang={lang} label={t.language} />
        <a className="btn" href={APP_URL}>
          {t.tryNav}
        </a>
        <HeaderMenu label={t.menu} links={t.footer.links} />
      </div>
    </header>
  );
}
