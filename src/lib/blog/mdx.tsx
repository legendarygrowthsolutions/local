import "server-only";
import type { ComponentType } from "react";
import { createHash } from "node:crypto";
import { evaluate, type EvaluateOptions } from "@mdx-js/mdx";
import * as runtime from "react/jsx-runtime";
import remarkGfm from "remark-gfm";
import { mdxComponents } from "@/components/blog/mdx-components";
import { blogGuard, blogOutline, readingMinutes, type Outline, type OutlineItem } from "./mdx-guard";

/**
 * Blog MDX, compiled on the server. `blogGuard` (see mdx-guard.ts) runs before anything is
 * evaluated, so the code `evaluate` executes is only the JSX calls MDX generates for markdown and
 * the allowed components: never anything an editor wrote.
 *
 * Compiled posts are cached by the hash of their source (a small LRU), so a page view doesn't
 * recompile a post that hasn't changed.
 */

export type CompiledPost = { Content: ComponentType<{ components?: object }>; toc: OutlineItem[]; words: number; minutes: number };
export type MdxResult = { ok: true; post: CompiledPost } | { ok: false; error: string; line: number | null; column: number | null };

const CACHE_MAX = 200;
const cache = new Map<string, Promise<MdxResult>>();

type VFileMessageLike = { reason?: string; message?: string; line?: number | null; column?: number | null; place?: { line?: number; column?: number; start?: { line?: number; column?: number } } };

function toError(e: unknown): MdxResult {
  const m = (e ?? {}) as VFileMessageLike;
  const line = m.line ?? m.place?.start?.line ?? m.place?.line ?? null;
  const column = m.column ?? m.place?.start?.column ?? m.place?.column ?? null;
  const reason = (m.reason ?? m.message ?? String(e)).replace(/\s+/g, " ").trim();
  return { ok: false, error: line ? `Line ${line}${column ? `, column ${column}` : ""}: ${reason}` : reason, line, column };
}

async function build(source: string): Promise<MdxResult> {
  const outline: Outline = { toc: [], words: 0 };
  try {
    const mod = await evaluate(source, {
      ...runtime,
      development: false,
      // The guard plugins use minimal local mdast types, so they are cast to the processor's plugin type.
      remarkPlugins: [remarkGfm, blogGuard, blogOutline(outline)] as unknown as EvaluateOptions["remarkPlugins"],
    });
    const Content = mod.default as CompiledPost["Content"];
    return { ok: true, post: { Content, toc: outline.toc, words: outline.words, minutes: readingMinutes(outline.words) } };
  } catch (e) {
    return toError(e);
  }
}

/** Compile (or fetch from the cache) a post body. Never throws: a bad body comes back as `{ ok: false }`. */
export function compileBlogMdx(source: string): Promise<MdxResult> {
  const key = createHash("sha256").update(source).digest("base64url");
  const hit = cache.get(key);
  if (hit) {
    cache.delete(key);
    cache.set(key, hit);
    return hit;
  }
  const p = build(source);
  cache.set(key, p);
  if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value!);
  return p;
}

/** The rendered body of a compiled post, with the blog's components. */
export function MdxBody({ post, className }: { post: CompiledPost; className?: string }) {
  const { Content } = post;
  return (
    <div className={className ?? "flex flex-col gap-5 text-[17px] leading-[1.75] text-ink-2 md:text-[18px]"}>
      <Content components={mdxComponents} />
    </div>
  );
}
