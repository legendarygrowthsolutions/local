/**
 * The life of one confirmed operator action (top up, charge, admit, sell ...).
 *
 * The idempotency key is made ONCE, when the operator confirms, and frozen together with the exact
 * request. A network failure, timeout or server error leaves us "unsure": the only thing offered is
 * Retry, which resends the SAME frozen request, so the server either does the work once or replays
 * its stored answer. A definite refusal (4xx) ends the action; doing it again is a new decision by
 * the operator (a new `begin`, a new key). While an action is pending or unsure nothing new can
 * begin, so a double tap can never mint a second key.
 */

export interface FrozenRequest {
  key: string;
  path: string;
  body: Record<string, unknown>;
}

export type ActionState<T, E = unknown> =
  | { status: "idle" }
  | { status: "pending"; request: FrozenRequest; attempts: number }
  | { status: "unsure"; request: FrozenRequest; attempts: number }
  | { status: "failed"; request: FrozenRequest; error: E }
  | { status: "done"; request: FrozenRequest; result: T };

export type ActionEvent<T, E = unknown> =
  | { type: "begin"; request: FrozenRequest }
  | { type: "retry" }
  | { type: "success"; key: string; result: T }
  | { type: "unsure"; key: string }
  | { type: "failed"; key: string; error: E }
  | { type: "reset" };

export function newIdempotencyKey(): string {
  const c = globalThis.crypto;
  if (c?.randomUUID) return c.randomUUID();
  const bytes = new Uint8Array(16);
  if (c?.getRandomValues) c.getRandomValues(bytes);
  else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Freeze a confirmed action: the key is created here and written into the body, nowhere else. */
export function freezeRequest(path: string, body: Record<string, unknown>, makeKey: () => string = newIdempotencyKey): FrozenRequest {
  const key = makeKey();
  return { key, path, body: { ...body, idempotencyKey: key } };
}

export const isBusy = (s: ActionState<unknown>) => s.status === "pending" || s.status === "unsure";

/** What a failed attempt means: `unsure` = it may have gone through (resend the same key); `definite` = it did not. */
export function classifyFailure(status: number, code?: string): "unsure" | "definite" {
  // `request_in_progress`: the server is still working on this very key, so the outcome isn't known yet.
  return status === 0 || status === 408 || status >= 500 || code === "request_in_progress" ? "unsure" : "definite";
}

export function actionReducer<T, E = unknown>(state: ActionState<T, E>, event: ActionEvent<T, E>): ActionState<T, E> {
  switch (event.type) {
    case "begin":
      // A confirmed action is still in flight or unresolved: ignore, never replace its key.
      if (state.status === "pending" || state.status === "unsure") return state;
      return { status: "pending", request: event.request, attempts: 1 };
    case "retry":
      if (state.status !== "unsure") return state;
      return { status: "pending", request: state.request, attempts: state.attempts + 1 };
    case "success":
      if (state.status !== "pending" || state.request.key !== event.key) return state;
      return { status: "done", request: state.request, result: event.result };
    case "unsure":
      if (state.status !== "pending" || state.request.key !== event.key) return state;
      return { status: "unsure", request: state.request, attempts: state.attempts };
    case "failed":
      if (state.status !== "pending" || state.request.key !== event.key) return state;
      return { status: "failed", request: state.request, error: event.error };
    case "reset":
      // Walking away from an unresolved action is not allowed: it must be retried until it is known.
      if (state.status === "pending" || state.status === "unsure") return state;
      return { status: "idle" };
  }
}
