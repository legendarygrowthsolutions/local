"use server";

import type { ReactNode } from "react";
import { BLOG_BODY_MAX } from "@/contracts";
import { getSessionUser } from "@/lib/session";
import { MdxBody } from "@/lib/blog/mdx";
import { previewBlogBody } from "@/services/blog";

export type BlogPreview = { ok: true; node: ReactNode; minutes: number; toc: { id: string; text: string; depth: 2 | 3 }[] } | { ok: false; error: string };

/**
 * The post editor's live preview. Compiled and rendered on the server with the same rules and
 * components as the public page (and no client-side eval, which the production CSP forbids).
 */
export async function previewBlogAction(body: string): Promise<BlogPreview> {
  const user = await getSessionUser();
  if (!user || user.role !== "admin") return { ok: false, error: "Superadmins only" };
  if (typeof body !== "string" || body.length > BLOG_BODY_MAX) return { ok: false, error: "The post is too long to preview" };
  const r = await previewBlogBody(user, body);
  if (!r.ok) return { ok: false, error: r.error };
  return { ok: true, node: <MdxBody post={r.post} />, minutes: r.post.minutes, toc: r.post.toc };
}
