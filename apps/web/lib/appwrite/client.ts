/**
 * The Appwrite SDK, loaded on demand (dynamic import) so it never weighs on first load.
 * Only lib/appwrite and lib/sync use it (§3: the UI never talks to Appwrite directly).
 */
import { appwriteConfig } from "./config";

type SDK = typeof import("appwrite");

let sdk: Promise<{ mod: SDK; client: InstanceType<SDK["Client"]> }> | null = null;

export function appwrite() {
  sdk ??= import("appwrite").then((mod) => ({
    mod,
    client: new mod.Client().setEndpoint(appwriteConfig.endpoint).setProject(appwriteConfig.projectId),
  }));
  return sdk;
}

export async function account() {
  const { mod, client } = await appwrite();
  return { mod, account: new mod.Account(client) };
}

export async function tables() {
  const { mod, client } = await appwrite();
  return { mod, tables: new mod.TablesDB(client) };
}

/** Appwrite errors carry an HTTP code and a type string. */
export function errorInfo(e: unknown): { code: number; type: string } {
  const x = e as { code?: unknown; type?: unknown };
  return { code: typeof x?.code === "number" ? x.code : 0, type: typeof x?.type === "string" ? x.type : "" };
}
