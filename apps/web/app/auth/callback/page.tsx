import { redirect } from "next/navigation";

/** Magic link / OAuth return (§10). Sign-in arrives in M2; until then this just returns to the app. */
export default function AuthCallback() {
  redirect("/settings");
}
