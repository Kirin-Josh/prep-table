import { APP_URL, type Lang } from "@/lib/site";
import { textOf } from "@/lib/text";
import { Icon } from "./bits";
import { DemoPlayer } from "./DemoPlayer";
import { DemoScreens } from "./DemoScreens";

export function Hero({ lang }: { lang: Lang }) {
  const t = textOf(lang);
  return (
    <section className="band hero" id="top">
      <div className="wrap">
        <div>
          <h1>
            {t.hero.h1a}
            <em>{t.hero.h1b}</em>
          </h1>
          <p className="lead q">{t.hero.lead}</p>
          <div className="acts">
            <a className="btn" href={APP_URL}>
              {t.try}
            </a>
            <a className="btn ghost" href="#photo">
              {t.hero.more}
            </a>
          </div>
          <ul className="facts">
            {t.hero.facts.map((f) => (
              <li key={f}>
                <Icon name="tick" />
                {f}
              </li>
            ))}
          </ul>
        </div>
        <DemoPlayer labels={{ region: t.demo.region, steps: t.demo.steps, pause: t.demo.pause, play: t.demo.play, chips: t.demo.chips, caption: t.demo.caption }}>
          <DemoScreens t={t} />
        </DemoPlayer>
      </div>
    </section>
  );
}
