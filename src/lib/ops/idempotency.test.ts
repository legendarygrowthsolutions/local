import { describe, expect, it } from "vitest";
import { actionReducer, classifyFailure, freezeRequest, newIdempotencyKey, type ActionState } from "./idempotency";

const idle: ActionState<string, string> = { status: "idle" };
let n = 0;
const seq = () => `key-${++n}-padding`;

describe("idempotency key lifecycle", () => {
  it("makes keys the server accepts (8–64 chars) and never the same twice", () => {
    const a = newIdempotencyKey();
    const b = newIdempotencyKey();
    expect(a.length).toBeGreaterThanOrEqual(8);
    expect(a.length).toBeLessThanOrEqual(64);
    expect(a).not.toBe(b);
  });

  it("writes the key into the frozen body once", () => {
    const r = freezeRequest("/x", { amount: 100 }, seq);
    expect(r.body).toEqual({ amount: 100, idempotencyKey: r.key });
  });

  it("retries an unsure action with the same key and body", () => {
    const req = freezeRequest("/topup", { amount: 500 }, seq);
    let s = actionReducer(idle, { type: "begin", request: req });
    s = actionReducer(s, { type: "unsure", key: req.key });
    expect(s.status).toBe("unsure");
    s = actionReducer(s, { type: "retry" });
    expect(s).toMatchObject({ status: "pending", attempts: 2 });
    expect(s.status === "pending" && s.request).toBe(req);
    s = actionReducer(s, { type: "unsure", key: req.key });
    s = actionReducer(s, { type: "retry" });
    expect(s.status === "pending" && s.request.body.idempotencyKey).toBe(req.key);
    s = actionReducer(s, { type: "success", key: req.key, result: "ok" });
    expect(s).toMatchObject({ status: "done", result: "ok" });
  });

  it("ignores a second confirm (double tap) while pending or unsure", () => {
    const first = freezeRequest("/charge", {}, seq);
    const second = freezeRequest("/charge", {}, seq);
    let s = actionReducer(idle, { type: "begin", request: first });
    s = actionReducer(s, { type: "begin", request: second });
    expect(s.status === "pending" && s.request.key).toBe(first.key);
    s = actionReducer(s, { type: "unsure", key: first.key });
    s = actionReducer(s, { type: "begin", request: second });
    expect(s.status === "unsure" && s.request.key).toBe(first.key);
  });

  it("can't be reset while the outcome is unknown", () => {
    const req = freezeRequest("/charge", {}, seq);
    let s = actionReducer(idle, { type: "begin", request: req });
    expect(actionReducer(s, { type: "reset" })).toBe(s);
    s = actionReducer(s, { type: "unsure", key: req.key });
    expect(actionReducer(s, { type: "reset" })).toBe(s);
  });

  it("a definite refusal ends the action; the next confirm gets a new key", () => {
    const req = freezeRequest("/charge", {}, seq);
    let s = actionReducer(idle, { type: "begin", request: req });
    s = actionReducer(s, { type: "failed", key: req.key, error: "insufficient_balance" });
    expect(s).toMatchObject({ status: "failed", error: "insufficient_balance" });
    expect(actionReducer(s, { type: "retry" })).toBe(s); // nothing to retry
    const again = freezeRequest("/charge", { topupShortfall: { method: "cash" } }, seq);
    s = actionReducer(s, { type: "begin", request: again });
    expect(s.status === "pending" && s.request.key).toBe(again.key);
    expect(again.key).not.toBe(req.key);
  });

  it("drops answers that belong to an older request", () => {
    const req = freezeRequest("/a", {}, seq);
    const s = actionReducer(idle, { type: "begin", request: req });
    expect(actionReducer(s, { type: "success", key: "someone-else", result: "x" })).toBe(s);
  });

  it("classifies failures", () => {
    expect(classifyFailure(0)).toBe("unsure");
    expect(classifyFailure(502)).toBe("unsure");
    expect(classifyFailure(408)).toBe("unsure");
    expect(classifyFailure(409)).toBe("definite");
    expect(classifyFailure(409, "request_in_progress")).toBe("unsure");
    expect(classifyFailure(403)).toBe("definite");
  });
});
