"use client";
import { useState } from "react";
import dynamic from "next/dynamic";
import { useTranslations } from "next-intl";
import { useLiveQuery } from "dexie-react-hooks";
import { planSubjects } from "@timetable/core";
import { accountsEnabled } from "@/lib/appwrite/config";
import { db } from "@/lib/db/db";
import { useClasses } from "@/lib/db/hooks";
import { IconBack, IconPlus, IconTrash } from "@/components/icons";
import { level, QuizPlay } from "@/components/QuizPlay";
import { btn, cx, Note, Sheet, TwoTapButton } from "@/components/ui";

const NewQuiz = dynamic(() => import("@/components/NewQuiz").then((m) => m.NewQuiz), {
  ssr: false,
  loading: () => <div className="h-72" aria-busy="true" />,
});

export default function NotesPage() {
  const t = useTranslations("quiz");
  const quizzes = useLiveQuery(() => db.quizzes.orderBy("createdAt").reverse().toArray(), []);
  const classes = useClasses();
  const [adding, setAdding] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);

  if (!quizzes || !classes) return <div className="min-h-dvh" aria-busy="true" />;
  const open = quizzes.find((q) => q.id === openId);
  const shell = "pt-[calc(env(safe-area-inset-top)+16px)] mx-auto flex min-h-dvh w-full max-w-[720px] flex-col gap-4 px-5 pb-40";

  if (open) {
    return (
      <main className={shell}>
        <div className="flex items-center gap-3">
          <button type="button" onClick={() => setOpenId(null)} aria-label={t("backToList")} className={btn.icon}>
            <IconBack />
          </button>
          <h1 className="m-0 min-w-0 truncate font-display text-xl font-bold">{open.topic}</h1>
        </div>
        <QuizPlay key={open.id} quiz={open} onClose={() => setOpenId(null)} />
      </main>
    );
  }

  return (
    <main className={shell}>
      <div className="flex items-end justify-between gap-2">
        <div>
          <p className="m-0 text-[13px] text-muted">{t("kicker")}</p>
          <h1 className="m-0 font-display text-[30px] font-bold leading-9 tracking-tight">{t("title")}</h1>
        </div>
        {accountsEnabled && (
          <button
            type="button"
            onClick={() => setAdding(true)}
            aria-haspopup="dialog"
            className="flex h-11 shrink-0 items-center gap-1.5 rounded-[14px] bg-accent px-4 text-sm font-semibold text-on-accent"
          >
            <IconPlus size={18} />
            {t("new")}
          </button>
        )}
      </div>

      {!accountsEnabled && <Note tone="info">{t("noAccounts")}</Note>}
      <Sheet open={adding} onClose={() => setAdding(false)} title={t("newTitle")} closeLabel={t("close")}>
        <NewQuiz
          subjects={planSubjects(classes).map((s) => s.name)}
          onMade={(id) => {
            setAdding(false);
            setOpenId(id);
          }}
        />
      </Sheet>

      {quizzes.length === 0 ? (
        <div className="flex flex-col gap-1.5 rounded-2xl border border-dashed border-line-strong p-5 text-center">
          <p className="m-0 font-semibold">{t("emptyTitle")}</p>
          <p className="m-0 text-sm leading-5 text-muted">{t("emptyBody")}</p>
        </div>
      ) : (
        <>
          <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
            {quizzes.map((q) => (
              <li key={q.id} className="flex items-center gap-1 rounded-2xl border border-line bg-surface p-1.5">
                <button type="button" onClick={() => setOpenId(q.id)} className="flex min-h-14 min-w-0 flex-1 items-center justify-between gap-3 rounded-xl px-2.5 py-2 text-left">
                  <span className="min-w-0">
                    <span className="block truncate text-[15px] font-semibold">{q.topic}</span>
                    <span className="block truncate text-[13px] text-muted">{[q.subject, t("count", { count: q.questions.length })].filter(Boolean).join(" · ")}</span>
                  </span>
                  <span className={cx("shrink-0 text-right text-[13px] font-semibold", q.score === null ? "text-accent-soft-ink" : "text-ink")}>
                    {q.score === null ? (
                      t("start")
                    ) : (
                      <>
                        {t("percent", { score: q.score })}
                        <span className="block font-medium text-muted">{t(`level.${level(q.score)}`)}</span>
                      </>
                    )}
                  </span>
                </button>
                <TwoTapButton
                  onConfirm={() => void db.quizzes.delete(q.id)}
                  ariaLabel={t("remove", { topic: q.topic })}
                  confirmLabel={t("removeConfirm")}
                  className="flex h-11 min-w-11 shrink-0 items-center justify-center rounded-xl px-2 text-[13px] font-semibold text-muted"
                  armedClassName="bg-warn-bg !text-warn-ink"
                >
                  <IconTrash />
                </TwoTapButton>
              </li>
            ))}
          </ul>
          <p className="m-0 text-[13px] leading-[18px] text-muted">{t("onDevice")}</p>
        </>
      )}
    </main>
  );
}
