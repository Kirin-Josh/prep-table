import type { ReactNode } from "react";
import type { Lang } from "@/lib/site";
import { textOf } from "@/lib/text";
import { COLOURS, Icon } from "./bits";

function Pair({ text, before, after }: { text: { from: string; via: string; to: string }; before: ReactNode; after: ReactNode }) {
  return (
    <div className="pair card">
      <div>
        <p className="lbl">{text.from}</p>
        <div className="paper">{before}</div>
      </div>
      <div className="via">
        <Icon name="arr" />
        <span>{text.via}</span>
      </div>
      <div>
        <p className="lbl">{text.to}</p>
        <div className="out">{after}</div>
      </div>
    </div>
  );
}

export function Photo({ lang }: { lang: Lang }) {
  const t = textOf(lang);
  const { photo: p, subjects: s, days, kinds: k, topics } = t;
  const classes = [
    [COLOURS.maths, s.maths, `${days.mon} 07:30`],
    [COLOURS.physics, s.physics, `${days.mon} 10:00`],
    [COLOURS.english, s.english, `${days.tue} 08:00`],
  ] as const;
  const colon = lang === "fr" ? " : " : ": ";
  return (
    <section className="band" id="photo" style={{ background: "var(--card)", borderBlock: "1px solid var(--line)" }}>
      <div className="wrap">
        <h2>{p.title}</h2>
        <p className="lead q" style={{ marginTop: 12 }}>
          {p.lead}
        </p>
        <div className="pairs">
          <Pair
            text={p.pairs[0]!}
            before={
              <>
                <p>Lundi 7h30 Maths A12</p>
                <p>Lundi 10h Physique Labo 2</p>
                <p>Mardi 8h Anglais B04</p>
              </>
            }
            after={classes.map(([colour, name, when]) => (
              <div className="r" key={name}>
                <i style={{ background: colour }} />
                <b>{name}</b>
                <span className="m">{when}</span>
              </div>
            ))}
          />
          <Pair
            text={p.pairs[1]!}
            before={
              <>
                <p>
                  <u>Dérivées</u>
                </p>
                <p>(xⁿ)′ = n·xⁿ⁻¹</p>
                <p>ex : (x²)′ = 2x, (x³)′ = 3x²</p>
              </>
            }
            after={
              <>
                <p style={{ fontWeight: 600 }}>{t.demo.quizQ}</p>
                <div className="r">x²</div>
                <div className="r" style={{ borderColor: "var(--brand)" }}>
                  <b>3x²</b>
                  <span className="m" style={{ color: "var(--brand)" }}>
                    <Icon name="tick" size={16} />
                  </span>
                </div>
              </>
            }
          />
          <Pair
            text={p.pairs[2]!}
            before={
              <>
                <p>
                  <u>Programme de mathématiques</u>
                </p>
                <p>1. Algèbre 2. Fonctions</p>
                <p>3. Intégrales 4. Probabilités</p>
              </>
            }
            after={
              <>
                <div className="r">
                  <span className="done">{t.today}</span>
                  <b>{k.learn + colon + topics[2]}</b>
                </div>
                <div className="r">
                  <b>{k.back + colon + topics[0]}</b>
                  <span className="m">{days.wed}</span>
                </div>
                <div className="r">
                  <b>{k.paper}</b>
                  <span className="m">{days.sat}</span>
                </div>
              </>
            }
          />
        </div>
        <p className="q" style={{ fontSize: 13, marginTop: 14 }}>
          {p.sample}
        </p>
      </div>
    </section>
  );
}
