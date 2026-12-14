"use client";
/** Opens "Why this plan?" (F3, §7) from the study plan. The rest loads when it's tapped. */
import { useState } from "react";
import dynamic from "next/dynamic";
import { useTranslations } from "next-intl";
import type { PlanFacts } from "@timetable/core";
import { accountsEnabled } from "@/lib/appwrite/config";
import { btn, cx, Sheet } from "./ui";

const WhyPlan = dynamic(() => import("./WhyPlan").then((m) => m.WhyPlan), {
  ssr: false,
  loading: () => <div className="h-56" aria-busy="true" />,
});

export function WhyPlanButton({ facts }: { facts: PlanFacts }) {
  const t = useTranslations("whyPlan");
  const [open, setOpen] = useState(false);
  // Without accounts there is no AI (§12).
  if (!accountsEnabled) return null;
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-haspopup="dialog" className={cx(btn.secondary, "h-12 w-full text-[15px]")}>
        {t("title")}
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title={t("title")} closeLabel={t("close")}>
        <WhyPlan facts={facts} />
      </Sheet>
    </>
  );
}
