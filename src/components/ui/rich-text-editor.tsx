"use client";

import { useEffect, useRef, useState } from "react";
import { Bold, Heading, Italic, Link2, List, ListOrdered, Underline, Unlink } from "lucide-react";
import { RICH_TEXT_MAX, SAFE_HREF, richTextLength, type RichBlock, type RichSpan } from "@/contracts";
import { cn } from "@/lib/utils";
import { richTextCls } from "./rich-text";

// ---------------------------------------------------------------------------
// Document <-> editable DOM. The editor's HTML never leaves the browser: on every change it is read
// back into the document tree, which is all that gets saved (and validated again on the server).
// ---------------------------------------------------------------------------

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function spansToHtml(spans: RichSpan[]) {
  return spans
    .map((s) => {
      let h = esc(s.text);
      if (s.u) h = `<u>${h}</u>`;
      if (s.i) h = `<i>${h}</i>`;
      if (s.b) h = `<b>${h}</b>`;
      if (s.href && SAFE_HREF.test(s.href)) h = `<a href="${esc(s.href)}">${h}</a>`;
      return h;
    })
    .join("");
}

export function docToHtml(doc: RichBlock[]) {
  if (!doc.length) return "<p><br></p>";
  return doc
    .map((b) => {
      if (b.type === "h") return `<h3>${spansToHtml(b.spans) || "<br>"}</h3>`;
      if (b.type === "p") return `<p>${spansToHtml(b.spans) || "<br>"}</p>`;
      return `<${b.type}>${b.items.map((it) => `<li>${spansToHtml(it) || "<br>"}</li>`).join("")}</${b.type}>`;
    })
    .join("");
}

type Marks = Omit<RichSpan, "text">;
const BLOCK = new Set(["P", "DIV", "H1", "H2", "H3", "H4", "H5", "H6", "UL", "OL", "LI", "BLOCKQUOTE", "PRE", "SECTION", "ARTICLE"]);

function sameMarks(a: Marks, b: Marks) {
  return !!a.b === !!b.b && !!a.i === !!b.i && !!a.u === !!b.u && (a.href ?? "") === (b.href ?? "");
}

function pushText(out: RichSpan[], text: string, m: Marks) {
  if (!text) return;
  const last = out[out.length - 1];
  if (last && sameMarks(last, m)) last.text += text;
  else out.push({ text, ...(m.b ? { b: true } : {}), ...(m.i ? { i: true } : {}), ...(m.u ? { u: true } : {}), ...(m.href ? { href: m.href } : {}) });
}

function marksOf(el: HTMLElement, m: Marks): Marks {
  const tag = el.tagName;
  const st = el.style;
  const next = { ...m };
  if (tag === "B" || tag === "STRONG" || Number(st.fontWeight) >= 600 || st.fontWeight === "bold") next.b = true;
  if (tag === "I" || tag === "EM" || st.fontStyle === "italic") next.i = true;
  if (tag === "U" || st.textDecoration.includes("underline") || st.textDecorationLine.includes("underline")) next.u = true;
  if (tag === "A") {
    const href = el.getAttribute("href")?.trim() ?? "";
    if (SAFE_HREF.test(href)) next.href = href;
  }
  return next;
}

/** Inline content of one block; a <br> starts a new line (`lines`). */
function readInline(node: Node, m: Marks, lines: RichSpan[][]) {
  for (const c of Array.from(node.childNodes)) {
    if (c.nodeType === Node.TEXT_NODE) pushText(lines[lines.length - 1], (c.textContent ?? "").replace(/ /g, " ").replace(/\s+/g, " "), m);
    else if (c instanceof HTMLElement) {
      if (c.tagName === "BR") lines.push([]);
      else readInline(c, marksOf(c, m), lines);
    }
  }
}

const trimSpans = (s: RichSpan[]) => {
  const out = s.map((x) => ({ ...x }));
  if (out[0]) out[0].text = out[0].text.replace(/^\s+/, "");
  if (out.length) out[out.length - 1].text = out[out.length - 1].text.replace(/\s+$/, "");
  return out.filter((x) => x.text);
};

export function htmlToDoc(root: HTMLElement): RichBlock[] {
  const doc: RichBlock[] = [];
  let loose: RichSpan[][] | null = null; // inline content sitting directly in the root
  const flushLoose = () => {
    if (loose) for (const l of loose) doc.push({ type: "p", spans: trimSpans(l) });
    loose = null;
  };
  const textBlock = (el: HTMLElement, type: "p" | "h") => {
    const lines: RichSpan[][] = [[]];
    readInline(el, marksOf(el, {}), lines);
    for (const l of lines) doc.push({ type, spans: trimSpans(l) });
  };
  const list = (el: HTMLElement) => {
    const items: RichSpan[][] = [];
    const walk = (n: HTMLElement) => {
      for (const li of Array.from(n.children) as HTMLElement[]) {
        if (li.tagName === "LI") {
          // A nested list becomes items of its own, after its parent item.
          const nested = Array.from(li.children).filter((c) => c.tagName === "UL" || c.tagName === "OL") as HTMLElement[];
          nested.forEach((x) => x.remove());
          const lines: RichSpan[][] = [[]];
          readInline(li, {}, lines);
          items.push(trimSpans(lines.flat()));
          nested.forEach(walk);
        } else if (li.tagName === "UL" || li.tagName === "OL") walk(li);
      }
    };
    walk(el.cloneNode(true) as HTMLElement);
    if (items.length) doc.push({ type: el.tagName === "OL" ? "ol" : "ul", items });
  };
  const visit = (parent: Node) => {
    for (const c of Array.from(parent.childNodes)) {
      if (c instanceof HTMLElement && BLOCK.has(c.tagName)) {
        flushLoose();
        if (c.tagName === "UL" || c.tagName === "OL") list(c);
        else if (/^H[1-6]$/.test(c.tagName)) textBlock(c, "h");
        else if (Array.from(c.children).some((x) => BLOCK.has(x.tagName))) visit(c);
        else textBlock(c, "p");
      } else {
        loose ??= [[]];
        if (c instanceof HTMLElement && c.tagName === "BR") loose.push([]);
        else if (c instanceof HTMLElement) readInline(c, marksOf(c, {}), loose);
        else if (c.nodeType === Node.TEXT_NODE) pushText(loose[loose.length - 1], (c.textContent ?? "").replace(/ /g, " "), {});
      }
    }
    flushLoose();
  };
  visit(root);
  // Drop empty paragraphs at either end; keep empty lines in the middle as spacing.
  const empty = (b: RichBlock) => !("items" in b) && !b.spans.length;
  while (doc.length && empty(doc[doc.length - 1])) doc.pop();
  while (doc.length && empty(doc[0])) doc.shift();
  return doc;
}

// ---------------------------------------------------------------------------

type Cmd = "bold" | "italic" | "underline" | "insertUnorderedList" | "insertOrderedList";
type Tool = { key: Cmd | "heading" | "link"; icon: typeof Bold; label: string };
const TOOLS: Tool[] = [
  { key: "bold", icon: Bold, label: "Bold" },
  { key: "italic", icon: Italic, label: "Italic" },
  { key: "underline", icon: Underline, label: "Underline" },
  { key: "heading", icon: Heading, label: "Heading" },
  { key: "insertUnorderedList", icon: List, label: "Bulleted list" },
  { key: "insertOrderedList", icon: ListOrdered, label: "Numbered list" },
  { key: "link", icon: Link2, label: "Link" },
];

/**
 * Small rich-text editor: bold, italic, underline, headings, lists and links. Pasted content comes
 * in as plain text, so formatting from Word or a web page can't bring hidden markup along.
 */
export function RichTextEditor({
  value,
  onChange,
  placeholder,
  label,
  invalid,
  minHeight = 180,
}: {
  value: RichBlock[];
  onChange: (doc: RichBlock[]) => void;
  placeholder?: string;
  label: string;
  invalid?: boolean;
  minHeight?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const last = useRef<string>("");
  const [active, setActive] = useState<Record<string, boolean>>({});
  const [length, setLength] = useState(() => richTextLength(value));
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkUrl, setLinkUrl] = useState("");
  const [linkError, setLinkError] = useState<string | null>(null);
  const savedRange = useRef<Range | null>(null);

  // Load the document into the editor when it changes from outside (first render, loading a draft).
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const key = JSON.stringify(value);
    if (key === last.current) return;
    last.current = key;
    el.innerHTML = docToHtml(value);
  }, [value]);

  const emit = () => {
    const el = ref.current;
    if (!el) return;
    const doc = htmlToDoc(el);
    last.current = JSON.stringify(doc);
    setLength(richTextLength(doc));
    onChange(doc);
  };

  const refreshActive = () => {
    const sel = document.getSelection();
    if (!sel || !ref.current || !sel.anchorNode || !ref.current.contains(sel.anchorNode)) return;
    let n: Node | null = sel.anchorNode;
    let heading = false;
    while (n && n !== ref.current) {
      if (n instanceof HTMLElement && /^H[1-6]$/.test(n.tagName)) heading = true;
      n = n.parentNode;
    }
    setActive({
      bold: document.queryCommandState("bold"),
      italic: document.queryCommandState("italic"),
      underline: document.queryCommandState("underline"),
      insertUnorderedList: document.queryCommandState("insertUnorderedList"),
      insertOrderedList: document.queryCommandState("insertOrderedList"),
      heading,
    });
  };

  useEffect(() => {
    document.addEventListener("selectionchange", refreshActive);
    return () => document.removeEventListener("selectionchange", refreshActive);
  }, []);

  const run = (cmd: Cmd) => {
    ref.current?.focus();
    document.execCommand(cmd);
    emit();
    refreshActive();
  };

  const toggleHeading = () => {
    ref.current?.focus();
    document.execCommand("formatBlock", false, active.heading ? "<p>" : "<h3>");
    emit();
    refreshActive();
  };

  const openLink = () => {
    const sel = document.getSelection();
    if (!sel || !sel.rangeCount || !ref.current?.contains(sel.anchorNode)) return;
    savedRange.current = sel.getRangeAt(0).cloneRange();
    const a = (sel.anchorNode instanceof HTMLElement ? sel.anchorNode : sel.anchorNode?.parentElement)?.closest("a");
    setLinkUrl(a?.getAttribute("href") ?? "https://");
    setLinkError(null);
    setLinkOpen(true);
  };

  const restore = () => {
    const sel = document.getSelection();
    ref.current?.focus();
    if (sel && savedRange.current) {
      sel.removeAllRanges();
      sel.addRange(savedRange.current);
    }
  };

  const applyLink = () => {
    let url = linkUrl.trim();
    if (/^[\w.-]+\.[a-z]{2,}(\/|$)/i.test(url)) url = `https://${url}`;
    if (/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(url)) url = `mailto:${url}`;
    if (!SAFE_HREF.test(url)) return setLinkError("Use a web address (https://…), an email or a phone number (tel:…)");
    restore();
    const sel = document.getSelection();
    if (sel?.isCollapsed) document.execCommand("insertText", false, url.replace(/^(https?:\/\/|mailto:|tel:)/, ""));
    if (sel && sel.isCollapsed && savedRange.current) {
      // Select the text just typed so it becomes the link.
      const r = savedRange.current.cloneRange();
      r.setEnd(sel.anchorNode!, sel.anchorOffset);
      sel.removeAllRanges();
      sel.addRange(r);
    }
    document.execCommand("createLink", false, url);
    setLinkOpen(false);
    emit();
  };

  const removeLink = () => {
    restore();
    document.execCommand("unlink");
    setLinkOpen(false);
    emit();
  };

  const onTool = (key: Tool["key"]) => {
    if (key === "heading") toggleHeading();
    else if (key === "link") openLink();
    else run(key);
  };
  const isEmpty = length === 0;
  const over = length > RICH_TEXT_MAX;

  return (
    <div className={cn("overflow-hidden rounded-xl border bg-surface transition-[border-color,box-shadow] focus-within:border-brand focus-within:shadow-[0_0_0_4px_var(--color-tint)]", invalid || over ? "border-danger" : "border-line-strong")}>
      <div role="toolbar" aria-label={`${label} formatting`} className="flex flex-wrap items-center gap-0.5 border-b border-line bg-field/60 px-1.5 py-1">
        {TOOLS.map((t) => (
          <button
            key={t.key}
            type="button"
            // Keep the selection in the editor when a button is pressed.
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onTool(t.key)}
            aria-label={t.label}
            aria-pressed={t.key === "link" ? undefined : !!active[t.key]}
            title={t.label}
            className={cn("grid size-9 place-items-center rounded-lg text-muted hover:bg-surface hover:text-ink", active[t.key] && "bg-surface text-brand shadow-sm")}
          >
            <t.icon className="size-4" strokeWidth={1.8} />
          </button>
        ))}
      </div>
      {linkOpen && (
        <div className="flex flex-col gap-1.5 border-b border-line bg-field/40 p-2">
          <div className="flex gap-2">
            <input
              autoFocus
              aria-label="Link address"
              className="h-10 min-w-0 flex-1 rounded-lg border border-line-strong bg-surface px-3 text-sm outline-none focus:border-brand"
              value={linkUrl}
              onChange={(e) => setLinkUrl(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  applyLink();
                } else if (e.key === "Escape") {
                  e.preventDefault();
                  setLinkOpen(false);
                  restore();
                }
              }}
              placeholder="https://"
            />
            <button type="button" onClick={applyLink} className="h-10 rounded-lg bg-brand px-3 text-sm font-semibold text-on-brand">
              Apply
            </button>
            <button type="button" onClick={removeLink} aria-label="Remove link" title="Remove link" className="grid size-10 place-items-center rounded-lg border border-line-strong hover:bg-surface">
              <Unlink className="size-4" />
            </button>
          </div>
          {linkError && <p className="text-xs text-danger">{linkError}</p>}
        </div>
      )}
      <div className="relative">
        {isEmpty && placeholder && <p className="pointer-events-none absolute left-3.5 top-3 text-[15px] text-subtle" aria-hidden>{placeholder}</p>}
        <div
          ref={ref}
          role="textbox"
          aria-multiline
          aria-label={label}
          aria-invalid={invalid || over || undefined}
          contentEditable
          suppressContentEditableWarning
          onInput={emit}
          onBlur={emit}
          onKeyUp={refreshActive}
          onPaste={(e) => {
            e.preventDefault();
            document.execCommand("insertText", false, e.clipboardData.getData("text/plain"));
          }}
          onDrop={(e) => e.preventDefault()}
          className={cn(richTextCls, "max-h-[480px] overflow-y-auto px-3.5 py-3 outline-none")}
          style={{ minHeight }}
        />
      </div>
      <p className={cn("border-t border-line px-3.5 py-1.5 text-right text-xs tabular-nums", over ? "font-semibold text-danger" : "text-subtle")}>
        {length.toLocaleString("en-IN")} / {RICH_TEXT_MAX.toLocaleString("en-IN")}
      </p>
    </div>
  );
}
