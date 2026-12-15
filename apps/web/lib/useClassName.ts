"use client";
import { useCallback } from "react";
import { useTranslations } from "next-intl";
import { STUDY_PREFIX } from "@timetable/core";

/**
 * Study sessions are saved as "Study: Maths" whatever the language: the planner and other devices know them
 * by that name. This turns it into the student's language for the screen; other names stay as typed.
 */
export function useClassName(): (name: string) => string {
  const t = useTranslations("study");
  return useCallback((name) => (name === "Study" ? t("one") : name.startsWith(STUDY_PREFIX) ? t("of", { name: name.slice(STUDY_PREFIX.length) }) : name), [t]);
}
