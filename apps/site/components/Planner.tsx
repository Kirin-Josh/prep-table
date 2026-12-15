import type { Lang } from "@/lib/site";
import { textOf } from "@/lib/text";
import { PlannerDemo } from "./PlannerDemo";

export function Planner({ lang }: { lang: Lang }) {
  const t = textOf(lang);
  const p = t.planner;
  return (
    <section className="band ex" id="planner">
      <div className="wrap">
        <div>
          <p className="plus-tag">
            <span className="p">{t.price.plus.name}</span>
            <span className="done">{t.price.launch}</span>
          </p>
          <h2>{p.title}</h2>
          <p className="lead">{p.lead}</p>
          <ol className="flow">
            {p.steps.map(([title, body], i) => (
              <li key={title}>
                <span className="n" aria-hidden="true">
                  {i + 1}
                </span>
                <span>
                  <b>{title}</b>
                  {body && <span className="s">{body}</span>}
                </span>
              </li>
            ))}
          </ol>
        </div>
        <PlannerDemo lang={lang} />
      </div>
    </section>
  );
}
