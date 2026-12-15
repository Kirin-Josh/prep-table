import type { ReactNode } from "react";
import { metadataOf, Shell } from "@/components/Shell";

export { viewport } from "@/components/Shell";
export const metadata = metadataOf("en");

export default function EnglishLayout({ children }: { children: ReactNode }) {
  return <Shell lang="en">{children}</Shell>;
}
