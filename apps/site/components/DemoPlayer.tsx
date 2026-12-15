"use client";
/**
 * Plays the hero screens (DemoScreens.tsx). It keeps no React state: the screens are rendered once on the server
 * and only classes change here, so a cheap phone doesn't re-render the page ten times a second.
 */
import { useEffect, useRef, type ReactNode } from "react";

interface Labels {
  region: string;
  steps: string;
  pause: string;
  play: string;
  chips: string[];
  caption: string;
}

const TICK = 100;
const MS_PER_LETTER = 85;

export function DemoPlayer({ children, labels }: { children: ReactNode; labels: Labels }) {
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const box = root.current!;
    const $ = <T extends HTMLElement>(q: string, from: ParentNode = box) => [...from.querySelectorAll<T>(q)];
    const phone = $(".screen")[0]!;
    const finger = $(".finger")[0]!;
    const screens = $(".sc");
    const chips = $<HTMLButtonElement>(".chips button");
    const toggle = $<HTMLButtonElement>(".pp")[0]!;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const stop = new AbortController();
    const { signal } = stop;

    let current = 1;
    let elapsed = 0;
    let playing = !still;
    let onScreen = true;
    let events: { at: number; run: () => void }[] = [];

    const cls = (e: HTMLElement) => e.dataset.cls!.split(":") as [string, string];
    const type = (s: HTMLElement, ms: number | null) => {
      for (const e of $("[data-type]", s)) {
        const text = e.dataset.text!;
        const n = ms === null ? text.length : Math.max(0, Math.floor((ms - Number(e.dataset.type)) / MS_PER_LETTER));
        e.textContent = text.slice(0, n);
      }
    };
    const point = (e: HTMLElement) => {
      const r = e.getBoundingClientRect();
      const p = phone.getBoundingClientRect();
      finger.style.left = `${r.left - p.left + r.width * 0.6}px`;
      finger.style.top = `${r.top - p.top + r.height / 2}px`;
      finger.style.opacity = "1";
    };
    const timeline = (s: HTMLElement) => {
      const list: typeof events = [];
      for (const e of $("[data-at]", s)) list.push({ at: Number(e.dataset.at), run: () => e.classList.add("in") });
      for (const e of $("[data-cls]", s)) list.push({ at: Number(cls(e)[0]), run: () => e.classList.add(cls(e)[1]) });
      for (const e of $("[data-tap]", s)) {
        const at = Number(e.dataset.tap);
        list.push({ at: at - 600, run: () => point(e) });
        list.push({
          at,
          run: () => {
            finger.classList.remove("tap");
            void finger.offsetWidth; // starts the tap animation again
            finger.classList.add("tap");
          },
        });
        list.push({ at: at + 500, run: () => (finger.style.opacity = "0") });
      }
      return list.sort((a, b) => a.at - b.at);
    };

    /** animate: from the start. Otherwise the finished screen. */
    const show = (i: number, animate: boolean) => {
      current = i;
      elapsed = 0;
      finger.style.opacity = "0";
      screens.forEach((s, k) => s.classList.toggle("on", k === i));
      chips.forEach((c, k) => {
        c.setAttribute("aria-pressed", String(k === i));
        c.classList.toggle("past", k < i);
        c.querySelector("b")!.style.width = animate || k !== i ? "" : "100%";
      });
      const s = screens[i]!;
      for (const e of $("[data-at]", s)) e.classList.toggle("in", !animate);
      for (const e of $("[data-cls]", s)) e.classList.toggle(cls(e)[1], !animate && !e.classList.contains("ses"));
      type(s, animate ? 0 : null);
      events = animate ? timeline(s) : [];
    };

    const tick = () => {
      if (!playing || !onScreen || document.hidden) return;
      elapsed += TICK;
      const s = screens[current]!;
      while (events[0] && events[0].at <= elapsed) events.shift()!.run();
      type(s, elapsed);
      const length = Number(s.dataset.dur);
      chips[current]!.querySelector("b")!.style.width = `${Math.min(100, (elapsed / length) * 100)}%`;
      if (elapsed >= length) show((current + 1) % screens.length, true);
    };

    box.classList.add("live");
    box.classList.toggle("anim", !still);
    toggle.hidden = still;
    show(still ? 1 : 0, !still);

    chips.forEach((c, k) => c.addEventListener("click", () => show(k, playing), { signal }));
    toggle.addEventListener(
      "click",
      () => {
        playing = !playing;
        toggle.classList.toggle("paused", !playing);
        toggle.setAttribute("aria-label", playing ? labels.pause : labels.play);
        show(current, playing);
      },
      { signal },
    );
    const seen = new IntersectionObserver((entries) => (onScreen = entries[0]!.isIntersecting));
    seen.observe(box);
    const timer = still ? undefined : setInterval(tick, TICK);
    return () => {
      stop.abort();
      seen.disconnect();
      clearInterval(timer);
      box.classList.remove("live", "anim");
    };
  }, [labels.pause, labels.play]);

  return (
    <div className="dl" ref={root} role="region" aria-label={labels.region}>
      <div className="phone">
        <div className="screen" aria-hidden="true">
          {children}
          <span className="finger" />
        </div>
      </div>
      <div className="ctl">
        <button className="pp" type="button" aria-label={labels.pause}>
          <svg className="i1" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <rect x="6" y="5" width="4" height="14" rx="1" />
            <rect x="14" y="5" width="4" height="14" rx="1" />
          </svg>
          <svg className="i2" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <path d="M8 5v14l11-7z" />
          </svg>
        </button>
        <div className="chips" role="group" aria-label={labels.steps}>
          {labels.chips.map((name, i) => (
            <button type="button" key={name} aria-pressed={i === 1}>
              <span>{name}</span>
              <i>
                <b />
              </i>
            </button>
          ))}
        </div>
      </div>
      <p className="dl-cap">{labels.caption}</p>
    </div>
  );
}
