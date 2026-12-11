/** 8-colour subject palette (SPEC §8.2), assigned in order. Stored values are the light ones. */
export const PALETTE = ["#2563EB", "#D97706", "#7C3AED", "#0D9488", "#DB2777", "#059669", "#DC2626", "#475569"] as const;

/** Paired dark-theme values, same order as PALETTE. */
export const PALETTE_DARK = ["#6D9BF5", "#F2B35E", "#B39DFA", "#2DD4BF", "#F58BC0", "#34D399", "#F87171", "#94A3B8"] as const;

export const colorFor = (index: number): string => PALETTE[((index % PALETTE.length) + PALETTE.length) % PALETTE.length]!;

/** Colour for a new subject: reuse its existing colour, otherwise the first palette colour not yet in use. */
export function pickColor(name: string, existing: { name: string; color: string }[]): string {
  const key = name.trim().toLowerCase();
  const same = existing.find((c) => c.name.trim().toLowerCase() === key);
  if (same) return same.color;
  const used = new Set(existing.map((c) => c.color.toUpperCase()));
  return PALETTE.find((c) => !used.has(c)) ?? colorFor(new Set(existing.map((c) => c.name.trim().toLowerCase())).size);
}
