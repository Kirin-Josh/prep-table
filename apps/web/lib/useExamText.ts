"use client";
import { useTranslations } from "next-intl";
import type { ExamSession, ExamTopic } from "@timetable/core";

/** What an exam session is about, in the student's language: "Learn", "Optics". */
export function useExamText() {
  const t = useTranslations("exam");
  return (s: Pick<ExamSession, "kind" | "topicIds">, topics: ExamTopic[]) => {
    const about = topics.filter((x) => s.topicIds.includes(x.id));
    return {
      label: t(`kind.${s.kind}`),
      /** Practice covers everything, so it names no topic. */
      title: about.map((x) => x.name).join(", ") || t("everything"),
      covers: about.length === 1 ? about[0]!.covers : "",
    };
  };
}
