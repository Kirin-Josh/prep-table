import { APP_URL, type Lang } from "@/lib/site";
import { textOf } from "@/lib/text";
import { Icon } from "./bits";

/** The limits are AI_LIMITS in packages/core/src/ai.ts. "Free during launch" is true while PLUS_FOR_ALL is on; with TRIAL, the trial's texts replace it (lib/text.ts). */
export function Price({ lang }: { lang: Lang }) {
  const t = textOf(lang);
  const p = t.price;
  const list = (items: string[]) => (
    <ul>
      {items.map((item) => (
        <li key={item}>
          <Icon name="tick" />
          <span>{item}</span>
        </li>
      ))}
    </ul>
  );
  return (
    <section className="band" id="price" style={{ background: "var(--card)", borderBlock: "1px solid var(--line)" }}>
      <div className="wrap" style={{ textAlign: "center" }}>
        <h2>{p.title}</h2>
        <div className="prices">
          <div className="price card">
            <div className="top">
              <h3>{p.free.name}</h3>
            </div>
            <p className="amt">{p.free.amount}</p>
            <p className="alt">{p.free.alt}</p>
            {list(p.free.items)}
            <a className="btn ghost" href={APP_URL}>
              {t.tryShort}
            </a>
          </div>
          <div className="price plus card">
            <div className="top">
              <h3>{p.plus.name}</h3>
              <span className="done">{p.launch}</span>
            </div>
            <p className="amt">
              {p.plus.amount} <small>{p.plus.per}</small>
            </p>
            <p className="alt">{p.plus.alt}</p>
            {list(p.plus.items)}
            <p className="pass">
              <strong>{p.plus.pass[0]}</strong> {p.plus.pass[1]}
            </p>
            <a className="btn" href={APP_URL}>
              {t.tryShort}
            </a>
          </div>
        </div>
        <p className="q" style={{ marginTop: 18 }}>
          {p.note}
        </p>
      </div>
    </section>
  );
}
