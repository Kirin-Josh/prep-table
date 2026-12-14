"use client";
import { useTranslations } from "next-intl";
import { updateProfile } from "@/lib/db/repo";
import { LANGUAGES, type Language } from "@/lib/language";
import { Segmented } from "./ui";

export function LanguageSwitch({ value }: { value: Language }) {
  const t = useTranslations("settings");
  return <Segmented label={t("language")} value={value} onChange={(locale) => void updateProfile({ locale })} options={LANGUAGES} />;
}
