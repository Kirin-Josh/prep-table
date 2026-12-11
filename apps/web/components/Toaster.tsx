"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { IconBell, IconX } from "./icons";

export interface ToastOptions {
  action?: { label: string; onClick: () => void };
  /** "reminder" toasts stay until dismissed or 30 s. */
  kind?: "info" | "reminder";
  title?: string;
  duration?: number;
}
interface Toast extends ToastOptions {
  id: number;
  message: string;
}

const Ctx = createContext<(message: string, opts?: ToastOptions) => void>(() => {});
export const useToast = () => useContext(Ctx);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const seq = useRef(0);
  const dismiss = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), []);
  const show = useCallback((message: string, opts: ToastOptions = {}) => {
    const id = ++seq.current;
    setToasts((t) => [...t.slice(-2), { id, message, ...opts }]);
  }, []);
  const value = useMemo(() => show, [show]);
  return (
    <Ctx.Provider value={value}>
      {children}
      <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-[96px] z-50 mx-auto flex max-w-[720px] flex-col gap-2 px-4">
        {toasts.map((t) => (
          <ToastView key={t.id} toast={t} onDone={() => dismiss(t.id)} />
        ))}
      </div>
    </Ctx.Provider>
  );
}

function ToastView({ toast, onDone }: { toast: Toast; onDone: () => void }) {
  const t = useTranslations("reminder");
  // §8.6: 4 s; undo snackbars get 5 s (M4); reminders stay up to 30 s.
  const ms = toast.duration ?? (toast.kind === "reminder" ? 30_000 : toast.action ? 5_000 : 4_000);
  useEffect(() => {
    const h = setTimeout(onDone, ms);
    return () => clearTimeout(h);
  }, [ms, onDone]);
  const reminder = toast.kind === "reminder";
  return (
    <div
      role={reminder ? "alert" : "status"}
      className="animate-rise pointer-events-auto flex items-center gap-3 rounded-[14px] bg-ink py-2 pl-4 pr-2 text-surface"
    >
      {reminder && (
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-highlight text-on-highlight">
          <IconBell size={18} />
        </span>
      )}
      <div className="min-w-0 flex-1 py-1.5">
        {toast.title && <p className="m-0 text-[15px] font-semibold">{toast.title}</p>}
        <p className={reminder ? "m-0 text-[13px] text-surface/80" : "m-0 text-sm"}>{toast.message}</p>
      </div>
      {toast.action && (
        <button
          type="button"
          onClick={() => {
            toast.action!.onClick();
            onDone();
          }}
          className="h-11 shrink-0 rounded-xl px-3 text-sm font-semibold text-surface underline underline-offset-2"
        >
          {toast.action.label}
        </button>
      )}
      {reminder && (
        <button type="button" onClick={onDone} aria-label={t("dismiss")} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-surface/80">
          <IconX />
        </button>
      )}
    </div>
  );
}
