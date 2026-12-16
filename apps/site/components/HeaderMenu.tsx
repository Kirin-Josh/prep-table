"use client";
import { useEffect, useRef } from "react";

/** The page's links on small screens. A plain <details>, so it opens before any script loads; the script only closes it. */
export function HeaderMenu({ label, links }: { label: string; links: [string, string][] }) {
  const menu = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const close = () => menu.current?.removeAttribute("open");
    const onClick = (e: MouseEvent) => {
      if (!menu.current?.contains(e.target as Node)) close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || !menu.current?.open) return;
      close();
      menu.current.querySelector("summary")?.focus();
    };
    document.addEventListener("click", onClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("click", onClick);
      document.removeEventListener("keydown", onKey);
    };
  }, []);
  return (
    <details className="menu" ref={menu}>
      <summary aria-label={label}>
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
          <path className="bars" d="M4 7h16M4 12h16M4 17h16" />
          <path className="cross" d="M6 6l12 12M18 6L6 18" />
        </svg>
      </summary>
      <nav aria-label={label}>
        <ul>
          {links.map(([href, text]) => (
            <li key={href}>
              <a href={href} onClick={() => menu.current?.removeAttribute("open")}>
                {text}
              </a>
            </li>
          ))}
        </ul>
      </nav>
    </details>
  );
}
