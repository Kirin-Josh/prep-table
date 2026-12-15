import type { Lang } from "@/lib/site";
import { Closing } from "./Closing";
import { Faq } from "./Faq";
import { Features } from "./Features";
import { Header } from "./Header";
import { Hero } from "./Hero";
import { More } from "./More";
import { Photo } from "./Photo";
import { Planner } from "./Planner";
import { Price } from "./Price";
import { Symbols } from "./Symbols";

export function Page({ lang }: { lang: Lang }) {
  return (
    <>
      <Symbols />
      <Header lang={lang} />
      <main>
        <Hero lang={lang} />
        <Photo lang={lang} />
        <Features lang={lang} />
        <Planner lang={lang} />
        <More lang={lang} />
        <Price lang={lang} />
        <Faq lang={lang} />
      </main>
      <Closing lang={lang} />
    </>
  );
}
