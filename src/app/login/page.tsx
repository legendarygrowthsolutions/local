import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { loginArea, loginPath, safeNext } from "@/lib/login-path";
import { LoginFlow } from "@/components/auth/login-flow";

export const metadata: Metadata = { title: "Log in", robots: { index: false } };

/** The guest login. Someone on their way to the staff portal or a console gets that area's own login instead. */
export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const next = safeNext((await searchParams).next);
  if (loginArea(next) !== "guest") redirect(loginPath(next));
  return (
    <Suspense>
      <LoginFlow />
    </Suspense>
  );
}
