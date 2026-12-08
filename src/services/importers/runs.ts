import "server-only";
import { gunzipSync, gzipSync } from "node:zlib";
import type { User } from "@/contracts";
import { newId } from "@/lib/crypto";
import { repo } from "@/repositories";
import type { ImportRun } from "@/repositories/types";
import { badRequest, conflict, notFound } from "../errors";
import { crawlCity, type CrawlOptions, type CrawlProgress } from "./khelomore/client";
import type { KmSnapshot } from "./khelomore/transform";

/**
 * Import runs: a background fetch of one source for one city (Superadmin → Imports).
 *
 *   start (API route) ──► queued ──after()──► running ──► done   (snapshot + counts saved; review & apply)
 *                                                    └──► failed (error saved)
 *
 * The route answers as soon as the row is written; the fetch runs in Next's `after()` on the long-lived
 * Node server, so closing the tab doesn't stop it, and progress ({ step, done, total }) is written to
 * the row as it goes for the page to poll. Only one queued/running run per source + city at a time
 * (checked and inserted in one transaction). A run still queued/running 30 minutes after it started
 * (the server restarted mid-fetch, say) is marked failed the next time runs are listed or started.
 */

export const IMPORT_SOURCES = ["khelomore"] as const;
export type ImportSource = (typeof IMPORT_SOURCES)[number];
export const STALE_RUN_MS = 30 * 60_000;
const STALE_ERROR = "Stopped: still running 30 minutes after it started (the server probably restarted). Start a new fetch.";

/** Fetch summary written when a run finishes; applies are appended by the importer. */
export interface RunSummary {
  fetched?: { venues: number; events: number; failures: number };
  applies?: unknown[];
  [k: string]: unknown;
}

export const encodeSnapshot = (s: KmSnapshot) => gzipSync(Buffer.from(JSON.stringify(s))).toString("base64");
export const decodeSnapshot = (text: string): KmSnapshot => JSON.parse(gunzipSync(Buffer.from(text, "base64")).toString("utf8"));

/** Mark runs stuck in queued/running for over 30 minutes as failed. */
export async function recoverStaleRuns(now = new Date()) {
  return repo.importRuns.failStale(new Date(now.getTime() - STALE_RUN_MS).toISOString(), now.toISOString(), STALE_ERROR);
}

/** Create a queued run, or 409 when one is already queued/running for this source and city. */
export async function startImportRun(opts: { source: string; cityId: string; user: User; now?: Date }): Promise<ImportRun> {
  const now = opts.now ?? new Date();
  if (!(IMPORT_SOURCES as readonly string[]).includes(opts.source)) throw badRequest("Unknown import source");
  const city = await repo.cities.byId(opts.cityId);
  if (!city) throw notFound("City not found");
  return repo.transaction(async () => {
    await recoverStaleRuns(now);
    if ((await repo.importRuns.active(opts.source, city.id)).length) throw conflict(`A fetch for ${city.name} is already running`, "import_running");
    return repo.importRuns.insert({
      id: newId("imp"),
      source: opts.source as ImportSource,
      cityId: city.id,
      status: "queued",
      startedBy: opts.user.id,
      startedAt: now.toISOString(),
      finishedAt: null,
      progress: { step: "queued", done: 0, total: 0 },
      error: null,
      summary: null,
    });
  });
}

// In-flight fetches in this process, so a test (or a second call) can wait for one.
const g = globalThis as typeof globalThis & { __importJobs?: Map<string, Promise<void>> };
const jobs = (g.__importJobs ??= new Map());

/** The in-process promise of a run being fetched, if any. */
export const importJob = (runId: string) => jobs.get(runId) ?? null;

export type FetchDeps = Pick<CrawlOptions, "fetch" | "sleep" | "delayMs" | "eventCityIds" | "events"> & { now?: () => Date };

/**
 * Fetch a queued run. Never throws: a failure is written to the run. Safe to call twice (the second
 * call returns the first one's promise).
 */
export function executeImportRun(runId: string, deps: FetchDeps = {}): Promise<void> {
  const running = jobs.get(runId);
  if (running) return running;
  const p = fetchRun(runId, deps).finally(() => jobs.delete(runId));
  jobs.set(runId, p);
  return p;
}

async function fetchRun(runId: string, { now: clockDep, ...deps }: FetchDeps) {
  const clock = clockDep ?? (() => new Date());
  const run = await repo.importRuns.byId(runId);
  if (!run || run.status !== "queued") return;
  try {
    const city = await repo.cities.byId(run.cityId);
    if (!city) throw new Error("City not found");
    await repo.importRuns.update(runId, { status: "running", progress: { step: "listing", done: 0, total: 0 } });
    // Progress is written when the step changes and at most once a second otherwise.
    let last = 0;
    let lastStep = "";
    const onProgress = async (p: CrawlProgress) => {
      const t = Date.now();
      if (p.step === lastStep && t - last < 1000) return;
      last = t;
      lastStep = p.step;
      await repo.importRuns.update(runId, { progress: p });
    };
    const snap = await crawlCity({ city, now: clock(), onProgress, ...deps });
    if (!snap.venues.length) throw new Error(`KheloMore returned no venues for ${city.name}${snap.failures?.length ? ` (${snap.failures.length} requests failed)` : ""}`);
    const summary: RunSummary = { fetched: { venues: snap.venues.length, events: snap.events.length, failures: snap.failures?.length ?? 0 }, applies: [] };
    // Marked failed as stale meanwhile (and maybe superseded by a newer run): leave it failed.
    if ((await repo.importRuns.byId(runId))?.status !== "running") return;
    await repo.importRuns.update(runId, {
      status: "done",
      finishedAt: clock().toISOString(),
      progress: { step: "done", done: snap.venues.length, total: snap.venues.length },
      snapshot: encodeSnapshot(snap),
      summary,
    });
  } catch (e) {
    console.error("[imports] run failed", runId, e);
    await repo.importRuns.update(runId, { status: "failed", finishedAt: clock().toISOString(), error: (e as Error).message || "Fetch failed" }).catch(() => {});
  }
}

/** Runs, newest first (stale ones recovered first). */
export async function listImportRuns(filter: { source?: string; cityId?: string; limit?: number } = {}, now = new Date()) {
  await recoverStaleRuns(now);
  return repo.importRuns.list(filter);
}

export async function getImportRun(runId: string, now = new Date()) {
  await recoverStaleRuns(now);
  const run = await repo.importRuns.byId(runId);
  if (!run) throw notFound("Import run not found");
  return run;
}

/** The fetched data of a finished run. */
export async function runSnapshot(run: ImportRun): Promise<KmSnapshot> {
  if (run.status !== "done") throw conflict(run.status === "failed" ? "This fetch failed; start a new one" : "This fetch hasn't finished yet", "run_not_done");
  const text = await repo.importRuns.snapshot(run.id);
  if (!text) throw conflict("This run has no fetched data", "run_not_done");
  return decodeSnapshot(text);
}
