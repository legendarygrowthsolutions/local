import { redirect } from "next/navigation";
import { loginArea, loginPath, safeNext } from "@/lib/login-path";

/** `/ops/login` is kept for old links and invites: staff now sign in at `/host/login`, which sends them on to their event. */
export default async function OpsLoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const asked = safeNext((await searchParams).next, "/ops");
  redirect(loginPath(loginArea(asked) === "staff" ? asked : "/ops"));
}
