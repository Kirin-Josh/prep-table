/** The <html> of both languages: each has its own root layout, so `lang` is right in the file itself. */
import type { Metadata, Viewport } from "next";
import { Inter, Plus_Jakarta_Sans } from "next/font/google";
import type { ReactNode } from "react";
import { LANG_KEY, movedScript, pathOf, SITE_URL, type Lang } from "@/lib/site";
import { textOf } from "@/lib/text";
import "@/app/globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });
const jakarta = Plus_Jakarta_Sans({ subsets: ["latin"], weight: ["700", "800"], variable: "--font-jakarta", display: "swap" });

/** On a first visit to /, a French browser goes to /fr. A choice made with the switch wins. Not on the old address, which forwards instead. */
const toFrench = `(function(){if(location.hostname==="getpreptable.appwrite.network")return;var l=null;try{l=localStorage.getItem("${LANG_KEY}")}catch(e){}if(l==="fr"||(l!=="en"&&/^fr\\b/i.test(navigator.language||"")))location.replace("/fr"+location.hash)})()`;

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#F2F2F5",
};

export function metadataOf(lang: Lang): Metadata {
  const { title, description, ogAlt } = textOf(lang).meta;
  const images = [{ url: `/og-${lang}.png`, width: 1200, height: 630, alt: ogAlt }];
  return {
    metadataBase: new URL(SITE_URL),
    title,
    description,
    alternates: { canonical: pathOf(lang), languages: { en: "/", fr: "/fr", "x-default": "/" } },
    openGraph: { type: "website", siteName: "Preptablo", title, description, url: pathOf(lang), locale: lang === "fr" ? "fr_FR" : "en_GB", images },
    twitter: { card: "summary_large_image", title, description, images },
    icons: { icon: "/icon.svg", apple: "/apple-icon.png" },
  };
}

export function Shell({ lang, children }: { lang: Lang; children: ReactNode }) {
  return (
    <html lang={lang} className={`${inter.variable} ${jakarta.variable}`}>
      <head>
        <script dangerouslySetInnerHTML={{ __html: movedScript }} />
        {lang === "en" && <script dangerouslySetInnerHTML={{ __html: toFrench }} />}
      </head>
      <body>{children}</body>
    </html>
  );
}
