/**
 * Sign-in (§11): Google and email magic link, both as Appwrite *tokens* that come back to
 * /auth/callback, where they become a session. Optional: the app works fully signed out.
 */
import { account, errorInfo } from "./client";
import { callbackUrl } from "./config";
import { appwriteRemote } from "./remote";
import { setAccount, signOutLocal, type Account } from "../sync/engine";

/** The signed-in Appwrite user, or null if there is no session. */
export async function fetchAccount(): Promise<Account | null> {
  const { account: acc } = await account();
  try {
    const u = await acc.get();
    return { userId: u.$id, email: u.email, name: u.name };
  } catch (e) {
    if (errorInfo(e).code === 401) return null;
    throw e;
  }
}

/** Leaves the app for Google; it returns to /auth/callback with tokenId and secret. */
export async function startGoogleSignIn(): Promise<void> {
  const { mod, account: acc } = await account();
  const url = callbackUrl();
  acc.createOAuth2Token({ provider: mod.OAuthProvider.Google, success: url, failure: `${url}?error=google` });
}

/** Emails a sign-in link (valid 1 hour). A new address creates the account. */
export async function sendMagicLink(email: string): Promise<void> {
  const { mod, account: acc } = await account();
  await acc.createMagicURLToken({ userId: mod.ID.unique(), email, url: callbackUrl() });
}

/** Turns the callback's token into a session and remembers who is signed in. */
export async function finishSignIn(tokenId: string, secret: string): Promise<Account> {
  const { account: acc } = await account();
  try {
    await acc.createSession({ tokenId, secret });
  } catch (e) {
    // Opening the same link twice: the first visit already made the session.
    if (errorInfo(e).type !== "user_session_already_exists") throw e;
  }
  const me = await fetchAccount();
  if (!me) throw new Error("no session");
  await setAccount(me);
  return me;
}

/** True if the account already holds classes or deadlines (asks "Merge or use account data?"). */
export async function accountHasData(userId: string): Promise<boolean> {
  for (const table of ["classes", "tasks"] as const) {
    if ((await appwriteRemote.list(table, userId, { limit: 1 })).length) return true;
  }
  return false;
}

export async function signOut(removeData: boolean): Promise<void> {
  // Reminders on this device belong to the account: stop them first, while the session still works.
  const { disablePush } = await import("../reminders/push");
  await disablePush().catch(() => {});
  try {
    const { account: acc } = await account();
    await acc.deleteSession({ sessionId: "current" });
  } catch {
    // Offline or already gone: signing out on this device still works.
  }
  await signOutLocal(removeData);
}
