import { en, type Text } from "./en";
import { fr } from "./fr";
import { TRIAL, type Lang } from "./site";

/** The free trial's texts in place of "free during launch" (hero fact, Plus badges, price note, first question). */
function withTrial(t: Text): Text {
  const [first, ...rest] = t.faq.items;
  return {
    ...t,
    hero: { ...t.hero, facts: [t.trial.fact, ...t.hero.facts.slice(1)] },
    price: { ...t.price, launch: t.trial.badge, note: t.trial.note },
    faq: { ...t.faq, items: [[first![0]!, t.trial.faq], ...rest] },
  };
}

const EN = TRIAL ? withTrial(en) : en;
const FR = TRIAL ? withTrial(fr) : fr;
export const textOf = (lang: Lang): Text => (lang === "fr" ? FR : EN);
export type { Text };
