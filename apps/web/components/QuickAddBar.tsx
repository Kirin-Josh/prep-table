"use client";
/** The quick-add entry on Week and Deadlines (F2, §7). Only this button is in first load; the rest comes when it's tapped. */
import { useState } from "react";
import dynamic from "next/dynamic";
import { useTranslations } from "next-intl";
import { accountsEnabled } from "@/lib/appwrite/config";
import { Sheet } from "./ui";

const QuickAdd = dynamic(() => import("./QuickAdd").then((m) => m.QuickAdd), {
  ssr: false,
  loading: () => <div className="h-56" aria-busy="true" />,
});

export function QuickAddBar() {
  const t = useTranslations("quickAdd");
  const [open, setOpen] = useState(false);
  // Without accounts there is no AI (§12), and the normal forms do the job.
  if (!accountsEnabled) return null;
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        data-tour="quickAdd"
        aria-haspopup="dialog"
        aria-label={t("title")}
        className="flex h-12 w-full items-center rounded-2xl border border-line-strong bg-surface px-4 text-left text-[15px] text-muted"
      >
        <span className="truncate">{t("bar")}</span>
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title={t("title")} closeLabel={t("close")}>
        <QuickAdd onDone={() => setOpen(false)} />
      </Sheet>
    </>
  );
}
