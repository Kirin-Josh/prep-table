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
        <svg role="img" aria-label="Preptable">
          <use href="#logo" />
        </svg>
        {CONTACT_EMAIL && (
          <p className="q">
            {t.contact} <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>
          </p>
        )}
      </footer>
    </>
  );
}
