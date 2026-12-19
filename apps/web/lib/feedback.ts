/**
 * "Send feedback" (the chat bubble): what bothers a student or what they'd improve, with screenshots. Goes straight to the
 * `feedback` table and bucket in Appwrite. Neither gives anyone read access, so only the project's owner sees it,
 * in the Appwrite console.
 */
import { appwrite, errorInfo } from "./appwrite/client";
import { appwriteConfig } from "./appwrite/config";

const FEEDBACK = "feedback"; // the table and the bucket
export const MAX_SHOTS = 3;
export const MAX_MESSAGE = 2000;
export const MAX_EDGE = 1600;

export const KINDS = ["problem", "idea"] as const;
export type Kind = (typeof KINDS)[number];

/** The ids are made with the draft, so sending again after a lost answer doesn't make a second copy. */
export interface Draft {
  id: string;
  userId: string;
  kind: Kind;
  message: string;
  locale: string;
  shots: { id: string; blob: Blob }[];
}

export type SendProblem = "offline" | "notSignedIn" | "tooMany" | "failed";

/** Null once it is sent. */
export async function sendFeedback(d: Draft): Promise<SendProblem | null> {
  if (!navigator.onLine) return "offline";
  try {
    const { mod, client } = await appwrite();
    const storage = new mod.Storage(client);
    for (const s of d.shots) {
      const file = new File([s.blob], `${d.id}-${s.id.slice(0, 4)}.jpg`, { type: "image/jpeg" });
      await once(() => storage.createFile({ bucketId: FEEDBACK, fileId: s.id, file, permissions: [] }));
    }
    await once(() =>
      new mod.TablesDB(client).createRow({
        databaseId: appwriteConfig.databaseId,
        tableId: FEEDBACK,
        rowId: d.id,
        data: {
          userId: d.userId,
          kind: d.kind,
          message: d.message,
          screenshots: d.shots.map((s) => s.id),
          locale: d.locale,
          device: `${innerWidth}×${innerHeight} ${navigator.userAgent}`.slice(0, 400),
        } as Record<string, unknown>,
        permissions: [],
      }),
    );
    return null;
  } catch (e) {
    const { code } = errorInfo(e);
    if (code === 401) return "notSignedIn";
    if (code === 429) return "tooMany";
    return navigator.onLine ? "failed" : "offline";
  }
}

/** 409: an earlier try already saved it. */
async function once(create: () => Promise<unknown>): Promise<void> {
  try {
    await create();
  } catch (e) {
    if (errorInfo(e).code !== 409) throw e;
  }
}
