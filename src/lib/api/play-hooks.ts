"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { CreatePlaySession, PlaySessionView } from "@/contracts";
import { api, qs } from "./client";

const key = (city: string, sport: string) => ["play", city, sport] as const;

/** A group's open games. Re-read every 30 s and on focus, so spots stay current without a reload. */
export function usePlaySessions(city: string, sport: string, initial: PlaySessionView[]) {
  return useQuery({
    queryKey: key(city, sport),
    queryFn: ({ signal }) => api<{ sessions: PlaySessionView[] }>(`/api/play${qs({ city, sport })}`, { signal }).then((r) => r.sessions),
    initialData: initial,
    staleTime: 10_000,
    refetchInterval: 30_000,
  });
}

/** Post, join, leave and cancel. Each writes the server's answer into the list, then re-reads it. */
export function usePlayActions(city: string, sport: string) {
  const qc = useQueryClient();
  const k = key(city, sport);
  const put = (s: PlaySessionView) =>
    qc.setQueryData<PlaySessionView[]>(k, (prev = []) => (prev.some((x) => x.id === s.id) ? prev.map((x) => (x.id === s.id ? s : x)) : [...prev, s]));
  const settle = () => qc.invalidateQueries({ queryKey: k });
  return {
    create: useMutation({
      mutationFn: (input: Omit<CreatePlaySession, "city" | "sport">) => api<{ session: PlaySessionView }>("/api/play", { body: { ...input, city, sport } }).then((r) => r.session),
      onSuccess: put,
      onSettled: settle,
    }),
    join: useMutation({
      mutationFn: (id: string) => api<{ session: PlaySessionView }>(`/api/play/${id}/join`, { method: "POST" }).then((r) => r.session),
      onSuccess: put,
      onSettled: settle,
    }),
    leave: useMutation({
      mutationFn: (id: string) => api<{ session: PlaySessionView }>(`/api/play/${id}/leave`, { method: "POST" }).then((r) => r.session),
      onSuccess: put,
      onSettled: settle,
    }),
    cancel: useMutation({
      mutationFn: (id: string) => api<{ ok: true }>(`/api/play/${id}/cancel`, { method: "POST" }),
      onSuccess: (_r, id) => qc.setQueryData<PlaySessionView[]>(k, (prev = []) => prev.filter((x) => x.id !== id)),
      onSettled: settle,
    }),
  };
}
