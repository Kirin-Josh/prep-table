/**
 * Sign-in (§11): Google, or a 6-digit code emailed by the `billing` function. Both end as Appwrite *tokens*
 * that /auth/callback turns into a session. Optional: the app works fully signed out.
 */
import { account, appwrite, errorInfo } from "./client";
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

export type CodeError = "email" | "wait" | "tooMany" | "busy" | "wrong" | "expired" | "offline" | "failed";
export class CodeFailure extends Error {
  constructor(
    readonly code: CodeError,
    /** Tries left after a wrong code; seconds to wait before another code. */
    readonly n?: number,
  ) {
    super(code);
  }
}

/** Asks the `billing` function, which sends codes from Preptable's Gmail (Appwrite's own emails often don't arrive). */
async function codeRequest(body: object): Promise<Record<string, unknown>> {
  if (!navigator.onLine) throw new CodeFailure("offline");
  const { mod, client } = await appwrite();
  let ex;
  try {
    ex = await new mod.Functions(client).createExecution({
      functionId: "billing",
      body: JSON.stringify(body),
      async: false,
      method: mod.ExecutionMethod.POST,
      headers: { "content-type": "application/json" },
    });
  } catch {
    throw new CodeFailure(navigator.onLine ? "failed" : "offline");
  }
  let json: Record<string, unknown> = {};
  try {
    json = JSON.parse(ex.responseBody) as Record<string, unknown>;
  } catch {
    // "failed" below
  }
  if (ex.responseStatusCode === 200) return json;
  const known: CodeError[] = ["email", "wait", "tooMany", "busy", "wrong", "expired"];
  const code = known.find((k) => k === json.error) ?? "failed";
  throw new CodeFailure(code, typeof json.left === "number" ? json.left : typeof json.seconds === "number" ? json.seconds : undefined);
}

/** Emails a 6-digit sign-in code (valid 10 minutes). A new address gets an account when the code is used. */
export async function sendSignInCode(email: string, locale: string): Promise<void> {
  await codeRequest({ action: "sendCode", email, locale });
}

/** The address and code typed: a token for /auth/callback, which makes the session. */
export async function checkSignInCode(email: string, code: string): Promise<{ userId: string; secret: string }> {
  const r = await codeRequest({ action: "verifyCode", email, code });
  if (typeof r.userId !== "string" || typeof r.secret !== "string") throw new CodeFailure("failed");
  return { userId: r.userId, secret: r.secret };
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
