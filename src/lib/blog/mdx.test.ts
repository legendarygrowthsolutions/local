import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { compileBlogMdx, MdxBody } from "./mdx";
import { readingMinutes, safeHref, safeImageSrc } from "./mdx-guard";

async function html(src: string) {
  const r = await compileBlogMdx(src);
  if (!r.ok) throw new Error(r.error);
  return { html: renderToStaticMarkup(createElement(MdxBody, { post: r.post })), post: r.post };
}

async function rejected(src: string) {
  const r = await compileBlogMdx(src);
  expect(r.ok).toBe(false);
  return r.ok ? null : r;
}

describe("blog MDX", () => {
  it("renders markdown, GFM and the blog components", async () => {
    const { html: out, post } = await html(
      [
        "# Title in body",
        "",
        "## Where to eat",
        "",
        "Some **bold** text and a [link](https://example.com) and an [inside link](/nagpur).",
        "",
        '<Callout type="tip" title="Book early">Weekends sell out.</Callout>',
        "",
        "| a | b |",
        "|---|---|",
        "| 1 | 2 |",
        "",
        "### Where to eat",
        "",
        "- [x] done",
        "- plain",
      ].join("\n"),
    );
    expect(out).toContain("<strong");
    expect(out).toContain('href="https://example.com"');
    expect(out).toContain('target="_blank"');
    expect(out).toContain("Book early");
    expect(out).toContain("<table");
    // A body h1 becomes h2 (the page title is the only h1).
    expect(out).not.toContain("<h1");
    expect(post.toc).toEqual([
      { id: "where-to-eat", text: "Where to eat", depth: 2 },
      { id: "where-to-eat-2", text: "Where to eat", depth: 3 },
    ]);
    expect(out).toContain('id="where-to-eat-2"');
    expect(post.words).toBeGreaterThan(10);
  });

  it("rejects anything that would run code, with a line number", async () => {
    const esm = await rejected("Intro\n\nexport const x = process.env\n");
    expect(esm?.line).toBe(3);
    expect(esm?.error).toMatch(/import.*export/);
    expect((await rejected("Hello {process.env.SECRET}"))?.error).toMatch(/Curly braces/);
    expect((await rejected("<Callout title={process.env.X}>x</Callout>"))?.error).toMatch(/use quotes/);
    expect((await rejected("<Callout {...props}>x</Callout>"))?.error).toMatch(/spreads/);
  });

  it("rejects tags and attributes outside the allow-list", async () => {
    expect((await rejected("<script>alert(1)</script>"))?.error).toMatch(/<script> isn't allowed/);
    expect((await rejected('<img src="x" onError="alert(1)" />'))?.error).toMatch(/<img> isn't allowed/);
    expect((await rejected('<Figure src="https://a.example/x.png" onError="alert(1)" />'))?.error).toMatch(/doesn't take “onError”/);
    expect((await rejected('<Callout style="color:red">x</Callout>'))?.error).toMatch(/doesn't take “style”/);
    expect((await rejected("<>fragment</>"))?.error).toMatch(/Empty tags/);
    for (const name of ["__proto__", "__defineGetter__", "constructor", "toString", "hasOwnProperty"]) {
      expect((await rejected(`<${name}>x</${name}>`))?.error).toMatch(/isn't allowed/);
    }
  });

  it("drops unsafe links and images at render time", async () => {
    const { html: out } = await html("[bad](javascript:alert(1)) and ![x](http://insecure.example/x.png) and ![ok](/media/img123abc)");
    expect(out).not.toContain("javascript:");
    expect(out).not.toContain("http://insecure");
    expect(out).toContain('src="/media/img123abc"');
    expect(safeHref("//evil.example")).toBeNull();
    expect(safeHref("mailto:hi@example.com")).toBe("mailto:hi@example.com");
    expect(safeImageSrc("data:image/png;base64,AAA")).toBeNull();
  });

  it("reports MDX syntax errors instead of throwing", async () => {
    const r = await rejected("Some <Callout>unclosed");
    expect(r?.line).toBe(1);
  });

  it("estimates reading time", () => {
    expect(readingMinutes(0)).toBe(1);
    expect(readingMinutes(1100)).toBe(5);
  });
});
