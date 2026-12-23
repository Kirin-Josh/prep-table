import { APP_URL, CONTACT_EMAIL, type Lang } from "@/lib/site";
import { textOf } from "@/lib/text";

export function Closing({ lang }: { lang: Lang }) {
  const t = textOf(lang);
  return (
    <>
      <section className="band cta">
        <div className="wrap">
          <h2>{t.cta.title}</h2>
          <p className="lead">{t.cta.lead}</p>
          <a className="btn" href={APP_URL}>
            {t.try}
          </a>
        </div>
      </section>
      <footer>
        <div className="wrap">
          <div className="foot">
            <svg role="img" aria-label="Preptablo">
              <use href="#logo" />
            </svg>
            <nav aria-label={t.footer.label}>
              <ul>
                {t.footer.links.map(([href, label]) => (
                  <li key={href}>
                    <a href={href}>{label}</a>
                  </li>
                ))}
                <li>
                  <a href={APP_URL}>{t.footer.app}</a>
                </li>
              </ul>
            </nav>
          </div>
          <div className="foot legal">
            <p>
              © {new Date().getFullYear()} Preptablo. {t.footer.rights}
            </p>
            {CONTACT_EMAIL && (
              <p>
                {t.contact} <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>
              </p>
            )}
          </div>
        </div>
      </footer>
    </>
  );
}
