import { SAFE_HREF, type RichBlock, type RichSpan } from "@/contracts";
import { cn } from "@/lib/utils";

/** Styles shared by the rendered text and the editor, so what the organiser types is what guests see. */
export const richTextCls =
  "text-[15px] leading-relaxed [&_a]:font-semibold [&_a]:text-brand [&_a]:underline [&_h3]:mt-3 [&_h3]:text-base [&_h3]:font-semibold [&_h3:first-child]:mt-0 [&_li]:my-0.5 [&_ol]:my-2 [&_ol]:list-decimal [&_ol]:pl-5 [&_p]:my-2 [&_p:first-child]:mt-0 [&_p:last-child]:mb-0 [&_ul]:my-2 [&_ul]:list-disc [&_ul]:pl-5";

function Span({ s }: { s: RichSpan }) {
  let node: React.ReactNode = s.text;
  if (s.u) node = <u>{node}</u>;
  if (s.i) node = <em>{node}</em>;
  if (s.b) node = <strong>{node}</strong>;
  // Checked again here (it was on save) so a bad row in the database still can't render a script link.
  if (s.href && SAFE_HREF.test(s.href)) {
    node = (
      <a href={s.href} target="_blank" rel="noopener noreferrer nofollow ugc">
        {node}
      </a>
    );
  }
  return node;
}

const Spans = ({ spans }: { spans: RichSpan[] }) => spans.map((s, i) => <Span key={i} s={s} />);

/** Renders a rich-text document (contracts/rich-text). React escapes every text node; there is no HTML in the data. */
export function RichText({ doc, className }: { doc: RichBlock[]; className?: string }) {
  return (
    <div className={cn(richTextCls, className)}>
      {doc.map((b, i) => {
        if (b.type === "h") return <h3 key={i}>{<Spans spans={b.spans} />}</h3>;
        if (b.type === "p") return <p key={i}>{b.spans.length ? <Spans spans={b.spans} /> : <br />}</p>;
        const List = b.type === "ol" ? "ol" : "ul";
        return (
          <List key={i}>
            {b.items.map((it, j) => (
              <li key={j}>
                <Spans spans={it} />
              </li>
            ))}
          </List>
        );
      })}
    </div>
  );
}
