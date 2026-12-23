import type { Metadata, Viewport } from "next";
import { Inter, Plus_Jakarta_Sans } from "next/font/google";
import { NextIntlClientProvider } from "next-intl";
import { getLocale, getTranslations } from "next-intl/server";
import { LanguageProvider } from "@/components/LanguageProvider";
import { Providers } from "@/components/Providers";
import { languageBootScript } from "@/lib/language";
import { themeBootScript } from "@/lib/theme";
import { movedBootScript } from "@/lib/moved";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });
const jakarta = Plus_Jakarta_Sans({ subsets: ["latin"], weight: ["500", "700"], variable: "--font-jakarta", display: "swap" });

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("app");
  return {
    title: { default: t("name"), template: `%s · ${t("name")}` },
    description: t("description"),
    manifest: "/manifest.webmanifest",
    applicationName: t("name"),
    appleWebApp: { capable: true, title: t("name"), statusBarStyle: "default" },
    icons: { icon: "/icons/preptablo-icon.svg", apple: "/icons/preptablo-apple-180.png" },
    formatDetection: { telephone: false },
  };
}

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#f2f2f5",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const locale = await getLocale();
  return (
    <html lang={locale === "en" ? "en-GB" : locale} className={`${inter.variable} ${jakarta.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: movedBootScript + ";" + themeBootScript + ";" + languageBootScript }} />
      </head>
      <body>
        <NextIntlClientProvider>
          <LanguageProvider>
            <Providers>{children}</Providers>
          </LanguageProvider>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
