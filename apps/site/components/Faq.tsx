import type { Lang } from "@/lib/site";
import { textOf } from "@/lib/text";

export function Faq({ lang }: { lang: Lang }) {
  const { faq } = textOf(lang);
  return (
    <section className="band" id="faq">
      <div className="wrap">
        <h2>{faq.title}</h2>
        <div className="faq">
          {faq.items.map(([question, answer]) => (
            <details className="card" key={question}>
              <summary>{question}</summary>
              <p className="q">{answer}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}
