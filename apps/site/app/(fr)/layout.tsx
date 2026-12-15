import type { ReactNode } from "react";
import { metadataOf, Shell } from "@/components/Shell";

export { viewport } from "@/components/Shell";
export const metadata = metadataOf("fr");

export default function FrenchLayout({ children }: { children: ReactNode }) {
  return <Shell lang="fr">{children}</Shell>;
}
