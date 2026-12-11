"use client";
import { useEffect, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useLiveQuery } from "dexie-react-hooks";
import { TabBar } from "@/components/TabBar";
import { db } from "@/lib/db/db";
import { getProfile } from "@/lib/db/repo";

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
  useEffect(() => {
    if (needsSetup) router.replace("/setup");
  }, [needsSetup, router]);

  if (needsSetup !== false) return <div className="min-h-dvh" aria-busy="true" />;
  return (
    <>
      {children}
      <TabBar />
    </>
  );
}
