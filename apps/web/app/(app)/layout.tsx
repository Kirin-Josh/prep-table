"use client";
import { useEffect, useState, type ReactNode } from "react";
import dynamic from "next/dynamic";
import { usePathname, useRouter } from "next/navigation";
import { useLiveQuery } from "dexie-react-hooks";
import { TabBar } from "@/components/TabBar";
import { db } from "@/lib/db/db";
import { getProfile } from "@/lib/db/repo";
import { introSeen, setIntroSeen } from "@/lib/intro";

// Loaded only for those who haven't seen it.
const Intro = dynamic(() => import("@/components/Intro").then((m) => m.Intro), { ssr: false });

/** Setup is shown when `onboarded` is false and there are no classes or tasks (§7). */
function useNeedsSetup(): boolean | undefined {
  return useLiveQuery(async () => {
    const p = await getProfile();
    if (p.onboarded) return false;
    const anyClass = await db.classes.filter((c) => c.deletedAt === null).first();
    const anyTask = await db.tasks.filter((t) => t.deletedAt === null).first();
    return !anyClass && !anyTask;
  }, []);
}

export default function AppLayout({ children }: { children: ReactNode }) {
  const needsSetup = useNeedsSetup();
  const router = useRouter();
  const path = usePathname();
  const [intro, setIntro] = useState(false);
  useEffect(() => {
    if (needsSetup) router.replace("/setup");
  }, [needsSetup, router]);
  // The first screen after setup is the week, or the study plan for those who built one straight away.
  useEffect(() => {
    if (needsSetup === false && (path === "/week" || path === "/plan") && !introSeen()) setIntro(true);
  }, [needsSetup, path]);

  if (needsSetup !== false) return <div className="min-h-dvh" aria-busy="true" />;
  return (
    <>
      {children}
      <TabBar />
      {intro && (
        <Intro
          onDone={() => {
            setIntroSeen(true);
            setIntro(false);
          }}
        />
      )}
    </>
  );
}
