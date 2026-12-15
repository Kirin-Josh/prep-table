import { en, type Text } from "./en";
import { fr } from "./fr";
import type { Lang } from "./site";

export const textOf = (lang: Lang): Text => (lang === "fr" ? fr : en);
export type { Text };
