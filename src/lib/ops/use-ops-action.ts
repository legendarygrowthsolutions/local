"use client";

import { useCallback, useEffect, useReducer, useRef } from "react";
import type { OpsState } from "@/contracts/festival";
import { OpsApiError, opsFetch } from "./api";
import { useOps } from "./context";
import { actionReducer, classifyFailure, freezeRequest, type ActionState, type FrozenRequest } from "./idempotency";

interface Callbacks<T> {
  onSuccess?: (result: T) => void;
  /** A definite refusal (4xx). On `stale_catalog` the fresh state has already been swapped in. */
  onError?: (error: OpsApiError) => void;
}

/**
 * One state-changing staff request with the idempotency rules built in (see ./idempotency).
 * `run` is the operator's confirmation: it mints the key. `retry` resends the same request after an
 * unknown outcome. While pending or unsure, `run` returns false and does nothing.
 */
export function useOpsAction<T>() {
  const { replaceState, holdLock } = useOps();
  const [state, dispatch] = useReducer(actionReducer<T, OpsApiError>, { status: "idle" } as ActionState<T, OpsApiError>);
  // Synchronous guard: two taps in the same frame must not both get past the reducer's check.
  const live = useRef<{ request: FrozenRequest; cbs: Callbacks<T> } | null>(null);

  const send = useCallback(
    async (request: FrozenRequest, cbs: Callbacks<T>) => {
      try {
        const result = await opsFetch<T>(request.path, { body: request.body });
        live.current = null;
        dispatch({ type: "success", key: request.key, result });
        cbs.onSuccess?.(result);
      } catch (e) {
        const err = e instanceof OpsApiError ? e : new OpsApiError(0, "offline", "No connection to the server.");
        if (classifyFailure(err.status, err.code) === "unsure") return dispatch({ type: "unsure", key: request.key });
        live.current = null;
        if (err.code === "stale_catalog" && err.extra.state) replaceState(err.extra.state as OpsState);
        dispatch({ type: "failed", key: request.key, error: err });
        cbs.onError?.(err);
      }
    },
    [replaceState],
  );

  const run = useCallback(
    (path: string, body: Record<string, unknown>, cbs: Callbacks<T> = {}) => {
      if (live.current) return false;
      const request = freezeRequest(path, body);
      live.current = { request, cbs };
      dispatch({ type: "begin", request });
      void send(request, cbs);
      return true;
    },
    [send],
  );

  const retry = useCallback(() => {
    const cur = live.current;
    if (!cur) return;
    dispatch({ type: "retry" });
    void send(cur.request, cur.cbs);
  }, [send]);

  const reset = useCallback(() => dispatch({ type: "reset" }), []);

  // Until the outcome is known the portal stays on this screen: leaving would lose the frozen request
  // and the operator would redo the action under a new key.
  const busy = state.status === "pending" || state.status === "unsure";
  useEffect(() => (busy ? holdLock() : undefined), [busy, holdLock]);

  return {
    state,
    run,
    retry,
    reset,
    pending: state.status === "pending",
    unsure: state.status === "unsure",
    busy,
    error: state.status === "failed" ? state.error : null,
    result: state.status === "done" ? state.result : null,
  };
}
export type OpsAction<T> = ReturnType<typeof useOpsAction<T>>;
