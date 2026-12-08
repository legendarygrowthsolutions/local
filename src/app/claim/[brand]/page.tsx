import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { getSessionUser } from "@/lib/session";
import { or404 } from "@/lib/or404";
import { claimPage } from "@/services/claims";
import { Logo } from "@/components/ui/logo";
import { ClaimFlow } from "./claim-flow";

export const metadata: Metadata = { title: "Claim your business", robots: { index: false, follow: false } };

/** `/claim/<brand>?place=<id>`: prove you run an imported business and take it over. Signed-in only. */
export default async function ClaimPage({ params, searchParams }: { params: Promise<{ brand: string }>; searchParams: Promise<{ place?: string }> }) {
  const { brand } = await params;
  const { place } = await searchParams;
  const user = await getSessionUser();
  if (!user) {
    const back = `/claim/${encodeURIComponent(brand)}${place ? `?place=${encodeURIComponent(place)}` : ""}`;
    redirect(`/login?next=${encodeURIComponent(back)}`);
  }
  const data = await or404(claimPage(brand, user));
  return (
    <div className="min-h-dvh bg-ground">
      <header className="mx-auto flex max-w-3xl items-center justify-between px-4 py-4 md:px-6">
        <Logo />
        <Link href="/" className="inline-flex items-center gap-1.5 text-sm font-semibold text-muted hover:text-ink">
          <ArrowLeft className="size-4" /> Back to exploring
        </Link>
      </header>
      <main className="mx-auto flex max-w-3xl flex-col gap-6 px-4 pb-16 pt-2 md:px-6">
        <ClaimFlow data={data} initialPlace={place ?? null} />
      </main>
    </div>
  );
}
