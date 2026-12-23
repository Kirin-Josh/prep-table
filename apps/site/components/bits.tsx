import type { CSSProperties, ReactNode } from "react";

export const COLOURS = { maths: "#2563EB", physics: "#7C3AED", english: "#0D9488", chemistry: "#DB2777" };

export function Icon({ name, size, className }: { name: "arr" | "tick"; size?: number; className?: string }) {
  return (
    <svg aria-hidden="true" width={size} height={size} className={className}>
      <use href={`#${name}`} />
    </svg>
  );
}

/** The orange label for the moment Preptablo has finished. `at`: when it appears in the demo (ms). */
export function Done({ children, at, style }: { children: ReactNode; at?: number; style?: CSSProperties }) {
  return (
    <span className="done" data-at={at} style={style}>
      <Icon name="tick" size={14} />
      {children}
    </span>
  );
}
