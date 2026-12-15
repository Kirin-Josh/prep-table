"use client";
import { useEffect, useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { isLesson, type Class } from "@timetable/core";
import { cap, dayNames } from "@/lib/time";
import { btn, cx } from "@/components/ui";
import { IconDownload, IconShare } from "@/components/icons";

const FILE = "my-timetable.png";

/** The week as a picture: drawn on a canvas, shown as a preview, ready to download or share. */
export function TimetableImage({ classes, studyHours }: { classes: Class[]; studyHours: string }) {
  const t = useTranslations("plan.image");
  const locale = useLocale();
  const [img, setImg] = useState<{ url: string; blob: Blob } | null>(null);
  const [failed, setFailed] = useState(false);
  const real = classes.filter(isLesson).length;
  const study = classes.length - real;

  const labels = useMemo(
    () => ({
      title: t("imgTitle"),
      subtitle: t("imgSubtitle", { classes: real, sessions: study, hours: studyHours }),
      days: dayNames(locale, "short").map(cap),
      legendClass: t("legendClass"),
      legendStudy: t("legendStudy"),
      study: t("study"),
    }),
    [t, locale, real, study, studyHours],
  );

  useEffect(() => {
    let url: string | null = null;
    let gone = false;
    import("@/lib/timetableImage")
      .then(({ timetablePng }) => timetablePng(classes, labels))
      .then((blob) => {
        if (gone) return;
        url = URL.createObjectURL(blob);
        setImg({ url, blob });
        setFailed(false);
      })
      .catch(() => !gone && setFailed(true));
    return () => {
      gone = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [classes, labels]);

  const file = img && typeof File !== "undefined" ? new File([img.blob], FILE, { type: "image/png" }) : null;
  const canShare = !!file && typeof navigator !== "undefined" && !!navigator.canShare?.({ files: [file] });

  return (
    <section className="flex flex-col gap-2.5" aria-labelledby="tt-image">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="tt-image" className="m-0 font-display text-lg font-bold">
          {t("title")}
        </h2>
        <p className="m-0 text-[13px] text-muted">{t("hint")}</p>
      </div>
      <div className="overflow-hidden rounded-[16px] border border-line bg-surface">
        {img ? (
          // eslint-disable-next-line @next/next/no-img-element -- a local blob URL, nothing to optimise
          <img src={img.url} alt={t("alt", { classes: real, sessions: study })} className="block h-auto w-full" />
        ) : (
          <p className="m-0 p-5 text-center text-sm text-muted" role="status">
            {failed ? t("failed") : t("making")}
          </p>
        )}
      </div>
      <div className="flex gap-2.5">
        <a
          href={img?.url}
          download={FILE}
          aria-disabled={!img}
          className={cx(btn.primary, "flex-1 gap-2 no-underline", !img && "pointer-events-none opacity-60")}
        >
          <IconDownload />
          {t("download")}
        </a>
        {canShare && (
          <button type="button" className={cx(btn.secondary, "gap-2")} onClick={() => navigator.share({ files: [file!], title: labels.title }).catch(() => {})}>
            <IconShare />
            {t("share")}
          </button>
        )}
      </div>
    </section>
  );
}
