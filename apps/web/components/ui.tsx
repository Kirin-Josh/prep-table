"use client";
import Link from "next/link";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { IconBack, IconBell, IconX } from "./icons";

/** Props that paint an element in a subject colour; globals.css swaps in the dark variant. Use with `bg-subject`. */
export const subjectProps = (color: string) => ({
  "data-subject": color.toUpperCase(),
  style: { "--subject-light": color } as React.CSSProperties,
});

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

export const btn = {
  primary:
    "inline-flex h-14 items-center justify-center rounded-2xl bg-accent px-5 text-base font-semibold text-on-accent disabled:opacity-60",
  secondary:
    "inline-flex h-14 items-center justify-center rounded-2xl border border-line bg-surface px-5 text-base font-semibold text-ink disabled:text-subtle",
  outline:
    "inline-flex h-13 min-h-11 items-center justify-center rounded-2xl border-[1.5px] border-ink px-5 text-[15px] font-semibold text-ink",
  icon: "inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[14px] border border-line bg-surface text-ink",
  ghost: "inline-flex h-11 items-center px-1 text-sm font-semibold text-muted",
};

export const inputCls =
  "h-[52px] w-full rounded-[14px] border border-line bg-surface px-4 text-base font-medium text-ink aria-[invalid=true]:border-warn-ink";

export function chipCls(on: boolean) {
  return cx(
    "h-11 rounded-xl border px-1 text-[13px] font-semibold",
    on ? "border-ink bg-ink text-surface" : "border-line bg-surface text-ink",
  );
}

/** Screen title row with a back link, as on the Add and Plan questions artboards. */
export function TopBar({ title, back, backLabel, right }: { title: string; back: string; backLabel: string; right?: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <Link href={back} aria-label={backLabel} className={btn.icon}>
        <IconBack />
      </Link>
      <h1 className="font-display text-xl font-bold">{title}</h1>
      <div className="w-11">{right}</div>
    </div>
  );
}

export function Field({
  label,
  hint,
  error,
  children,
  htmlFor,
  optional,
}: {
  label: ReactNode;
  hint?: ReactNode;
  error?: string | null;
  children: ReactNode;
  htmlFor?: string;
  optional?: string;
}) {
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={htmlFor} className="text-sm font-semibold">
        {label} {optional && <span className="font-normal text-muted">{optional}</span>}
      </label>
      {children}
      {hint && !error && <p className="m-0 text-[13px] text-muted">{hint}</p>}
      <ErrorText>{error}</ErrorText>
    </div>
  );
}

export function ErrorText({ children, id }: { children?: ReactNode; id?: string }) {
  if (!children) return null;
  return (
    <p id={id} role="alert" className="m-0 text-[13px] font-medium text-warn-ink">
      {children}
    </p>
  );
}

/** Radio group drawn as segmented buttons. */
export function Segmented<T extends string | number>({
  label,
  value,
  options,
  onChange,
  cols,
  size = "md",
}: {
  label: string;
  value: T;
  options: { value: T; label: ReactNode; hint?: ReactNode }[];
  onChange: (v: T) => void;
  cols?: number;
  size?: "md" | "lg";
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const idx = options.findIndex((o) => o.value === value);
  const move = (d: number) => {
    const n = (Math.max(idx, 0) + d + options.length) % options.length;
    onChange(options[n]!.value);
    refs.current[n]?.focus();
  };
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="grid gap-2"
      style={{ gridTemplateColumns: `repeat(${cols ?? options.length}, minmax(0, 1fr))` }}
      onKeyDown={(e) => {
        if (e.key === "ArrowRight" || e.key === "ArrowDown") (e.preventDefault(), move(1));
        if (e.key === "ArrowLeft" || e.key === "ArrowUp") (e.preventDefault(), move(-1));
      }}
    >
      {options.map((o, i) => {
        const on = o.value === value;
        return (
          <button
            key={String(o.value)}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            role="radio"
            aria-checked={on}
            tabIndex={on || (idx < 0 && i === 0) ? 0 : -1}
            onClick={() => onChange(o.value)}
            className={cx(
              "rounded-xl border px-1.5 text-[13px] font-semibold",
              size === "lg" ? "py-3" : "min-h-11",
              on ? "border-ink bg-ink text-surface" : "border-line bg-surface text-ink",
            )}
          >
            <span className="block">{o.label}</span>
            {o.hint && <span className="mt-0.5 block text-xs font-medium opacity-80">{o.hint}</span>}
          </button>
        );
      })}
    </div>
  );
}

/** Multi-select day chips (aria-pressed). */
export function DayChips({ labels, value, onChange, label }: { labels: string[]; value: boolean[]; onChange: (v: boolean[]) => void; label: string }) {
  return (
    <div role="group" aria-label={label} className="grid gap-1" style={{ gridTemplateColumns: `repeat(${labels.length}, minmax(0, 1fr))` }}>
      {labels.map((l, i) => (
        <button
          key={i}
          type="button"
          aria-pressed={value[i]}
          aria-label={l}
          onClick={() => onChange(value.map((v, j) => (j === i ? !v : v)))}
          className={chipCls(!!value[i])}
        >
          <span aria-hidden="true">{l.slice(0, 1).toUpperCase()}</span>
        </button>
      ))}
    </div>
  );
}

export function Switch({ checked, onChange, children }: { checked: boolean; onChange: (v: boolean) => void; children: ReactNode }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="flex h-15 min-h-11 w-full items-center justify-between rounded-2xl border border-line bg-surface px-4 py-4 text-left text-[15px]"
    >
      {children}
      <span className={cx("flex h-7 w-12 shrink-0 rounded-full p-[3px]", checked ? "justify-end bg-accent" : "justify-start bg-line-strong")}>
        <span className="h-[22px] w-[22px] rounded-full bg-white" />
      </span>
    </button>
  );
}

export function Stepper({
  value,
  min,
  max,
  onChange,
  lessLabel,
  moreLabel,
  label,
}: {
  value: number;
  min: number;
  max: number;
  onChange: (v: number) => void;
  lessLabel: string;
  moreLabel: string;
  label: string;
}) {
  const id = useId();
  return (
    <div className="flex items-center gap-1">
      <button type="button" aria-label={lessLabel} aria-controls={id} disabled={value <= min} onClick={() => onChange(Math.max(min, value - 1))} className="h-11 w-11 rounded-xl border border-line bg-bg text-xl font-semibold disabled:opacity-40">
        −
      </button>
      <output id={id} aria-live="polite" aria-label={label} className="w-11 text-center font-display text-xl font-bold">
        {value}
      </output>
      <button type="button" aria-label={moreLabel} aria-controls={id} disabled={value >= max} onClick={() => onChange(Math.min(max, value + 1))} className="h-11 w-11 rounded-xl border border-line bg-bg text-xl font-semibold disabled:opacity-40">
        +
      </button>
    </div>
  );
}

/** Titled card of settings (Settings, Profile). */
export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="m-0 text-[13px] font-semibold uppercase tracking-wide text-muted">{title}</h2>
      <div className="flex flex-col gap-3 rounded-2xl border border-line bg-surface p-4">{children}</div>
    </section>
  );
}

/** Destructive action: first tap arms it (label changes), second tap within 4 s confirms. No confirm() dialogs. */
export function TwoTapButton({
  onConfirm,
  label,
  confirmLabel,
  className,
  armedClassName,
  children,
  ariaLabel,
}: {
  onConfirm: () => void;
  label?: ReactNode;
  confirmLabel: string;
  className?: string;
  armedClassName?: string;
  children?: ReactNode;
  ariaLabel?: string;
}) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), 4000);
    return () => clearTimeout(t);
  }, [armed]);
  return (
    <button
      type="button"
      aria-label={armed ? confirmLabel : ariaLabel}
      onClick={() => {
        if (armed) {
          setArmed(false);
          onConfirm();
        } else setArmed(true);
      }}
      onBlur={() => setArmed(false)}
      className={cx(className, armed && armedClassName)}
    >
      {armed ? <span aria-live="assertive">{confirmLabel}</span> : (children ?? label)}
    </button>
  );
}

/** Notice (§8.6): warning = warn colours; info = surface-2 with a bell icon. */
export function Note({ children, tone = "warn" }: { children: ReactNode; tone?: "warn" | "info" }) {
  if (tone === "warn") {
    return (
      <p role="note" className="m-0 rounded-xl bg-warn-bg px-3 py-2.5 text-[13px] leading-[18px] text-warn-ink">
        {children}
      </p>
    );
  }
  return (
    <div role="note" className="flex items-start gap-2.5 rounded-xl bg-surface-2 px-3 py-2.5 text-[13px] leading-[18px] text-ink">
      <span className="mt-px shrink-0 text-muted">
        <IconBell size={16} />
      </span>
      <p className="m-0">{children}</p>
    </div>
  );
}

/** Shell for full-height screens: max width 720px, safe-area padding. */
export function Screen({ children, className }: { children: ReactNode; className?: string }) {
  return <main className={cx("mx-auto flex w-full max-w-[720px] flex-col px-5 pt-[calc(env(safe-area-inset-top)+16px)]", className)}>{children}</main>;
}

/**
 * Bottom sheet (§8.7 Deadlines). A modal <dialog>: focus is trapped, Escape closes it and the page behind is inert.
 * Tapping the dimmed backdrop also closes it. `keep`: what was typed stays while it is closed.
 */
export function Sheet({ open, keep, onClose, title, closeLabel, children }: { open: boolean; keep?: boolean; onClose: () => void; title: string; closeLabel: string; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      d.showModal();
      // showModal() focuses the first focusable (the close button); start on the first field instead.
      d.querySelector<HTMLElement>("input:not([type=file]), textarea, select")?.focus();
    }
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="sheet m-0 mt-auto max-h-[92dvh] w-full max-w-none overflow-y-auto rounded-t-[20px] border-0 bg-surface p-0 text-ink"
    >
      {(open || keep) && (
        <div className="pb-[calc(env(safe-area-inset-bottom)+24px)] mx-auto flex max-w-[720px] flex-col gap-4 px-5 pt-3">
          <span className="mx-auto h-1 w-10 rounded-full bg-line-strong" aria-hidden="true" />
          <div className="flex items-center justify-between gap-2">
            <h2 id={titleId} className="m-0 font-display text-xl font-bold">
              {title}
            </h2>
            <button type="button" onClick={onClose} aria-label={closeLabel} className={btn.icon}>
              <IconX />
            </button>
          </div>
          {children}
        </div>
      )}
    </dialog>
  );
}
