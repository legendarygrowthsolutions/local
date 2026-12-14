"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { LoaderCircle, LogOut } from "lucide-react";
import { toast } from "sonner";
import { useLogout } from "@/lib/api/hooks";
import { cn } from "@/lib/utils";

/**
 * Log out of the staff portal. Two taps (the first arms it for a few seconds) so a stray tap on a busy
 * counter doesn't sign the device out. Afterwards it lands on the login screen, ready for the next person.
 * `blocked` holds it while an action is pending, like the portal's other links.
 */
export function OpsLogout({ blocked = false, onBlocked, compact = false, className }: { blocked?: boolean; onBlocked?: () => void; compact?: boolean; className?: string }) {
  const logout = useLogout();
  const qc = useQueryClient();
  const router = useRouter();
  const [armed, setArmed] = useState(false);

  useEffect(() => {
    if (!armed) return;
    const t = window.setTimeout(() => setArmed(false), 4000);
    return () => window.clearTimeout(t);
  }, [armed]);

  const onClick = () => {
    if (blocked) return void onBlocked?.();
    if (!armed) return setArmed(true);
    logout.mutate(undefined, {
      onSuccess: () => {
        // Shared device: drop everything the last person loaded.
        qc.clear();
        router.replace(`/login?next=${encodeURIComponent("/ops")}`);
        router.refresh();
      },
      onError: () => {
        setArmed(false);
        toast.error("Couldn't log out. Check the connection and try again.");
      },
    });
  };

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={logout.isPending}
      aria-disabled={blocked || undefined}
      className={cn(
        "flex h-12 shrink-0 items-center gap-1.5 rounded-xl px-3 text-sm font-semibold",
        armed ? "bg-danger text-surface" : "border border-line-strong text-danger",
        className,
      )}
    >
      {logout.isPending ? <LoaderCircle className="size-4 animate-spin" /> : <LogOut className="size-4" />}
      {/* Narrow headers show only the icon until it's armed. */}
      <span className={cn(!armed && !logout.isPending && compact && "max-sm:sr-only")}>{logout.isPending ? "Logging out…" : armed ? "Tap to confirm" : "Log out"}</span>
    </button>
  );
}
