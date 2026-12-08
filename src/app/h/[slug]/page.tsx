import { permanentRedirect } from "next/navigation";

type Params = Promise<{ slug: string }>;

/**
 * Old host page URL. Brand (host) pages live at `/b/<slug>` now; this only redirects there (308).
 * `/h/<slug>.md` lands here too and goes on to `/b/<slug>.md`, the markdown twin.
 */
export default async function OldHostPage({ params }: { params: Params }) {
  const { slug } = await params;
  permanentRedirect(`/b/${encodeURIComponent(slug)}`);
}
