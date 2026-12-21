"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { IconBook, IconCalendar, IconCheckSquare, IconQuiz, IconUser } from "./icons";
import { cx } from "./ui";

const TABS = [
  { href: "/week", key: "week", Icon: IconCalendar },
  { href: "/plan", key: "plan", Icon: IconBook },
  { href: "/notes", key: "notes", Icon: IconQuiz },
  { href: "/deadlines", key: "deadlines", Icon: IconCheckSquare },
  { href: "/profile", key: "profile", Icon: IconUser },
] as const;

/** Bottom tab bar, shown on Week, Study plan, Quiz, Deadlines and Profile only. */
export function TabBar() {
  const t = useTranslations("nav");
  const path = usePathname();
  if (!TABS.some((x) => x.href === path)) return null;
  return (
    <nav aria-label={t("main")} className="pb-[env(safe-area-inset-bottom)] fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface">
      <div className="mx-auto grid h-[76px] max-w-[720px] grid-cols-5 px-1 pb-2 pt-1.5">
        {TABS.map(({ href, key, Icon }) => {
          const on = path === href;
          return (
            <Link
              key={href}
              href={href}
              data-tour={key}
              aria-current={on ? "page" : undefined}
              className={cx("flex flex-col items-center justify-center gap-1 text-xs", on ? "font-semibold text-accent-soft-ink" : "font-medium text-muted")}
            >
              <Icon />
              {t(key)}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
