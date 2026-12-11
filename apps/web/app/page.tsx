import { redirect } from "next/navigation";

/** Home is the week view; the (app) layout sends first-time users to /setup. */
export default function Home() {
  redirect("/week");
}
