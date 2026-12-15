import type { Lang } from "@/lib/site";
import { textOf } from "@/lib/text";

/** In the order of `more.items`: calendar, tick box, bell, no signal, two languages. */
const ICONS = [
  ["M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z", "M3 10h18M8 3v4M16 3v4"],
  ["M9 11l3 3 8-8", "M20 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9"],
  ["M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9", "M10.3 21a1.9 1.9 0 0 0 3.4 0"],
  ["M2 8.5a15 15 0 0 1 20 0M5 12a10 10 0 0 1 14 0M8.5 15.5a5 5 0 0 1 7 0M3 3l18 18"],
  ["M4 5h8M8 3v2M6 5c0 4 3 7 6 8M10 5c-1 4-4 7-7 8", "M13 21l4-10 4 10M14.5 17h5"],
];

export function More({ lang }: { lang: Lang }) {
  const { more } = textOf(lang);
  return (
    <section className="band" id="more">
      <div className="wrap">
        <h2>{more.title}</h2>
        <div className="else">
          {more.items.map((item, i) => (
            <div className="card" key={item}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                {ICONS[i]!.map((d) => (
                  <path key={d} d={d} />
                ))}
              </svg>
              <p>{item}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
