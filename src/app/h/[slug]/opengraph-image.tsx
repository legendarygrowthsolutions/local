import { getHostProfile } from "@/services/discover";
import { OG, OG_SIZE, ogFonts, ogJpeg, ogWordmark, Wordmark } from "@/lib/og";
import { SITE_NAME, SITE_TAGLINE } from "@/lib/utils";

export const size = OG_SIZE;
export const contentType = "image/jpeg";
export const alt = `Host on ${SITE_NAME}`;

export default async function OgImage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const [p, fonts, mark] = await Promise.all([getHostProfile(slug).catch(() => null), ogFonts(), ogWordmark()]);
  const line = p
    ? [p.events.length ? `${p.events.length} upcoming` : null, p.venues.length ? `${p.venues.length} ${p.venues.length === 1 ? "venue" : "venues"}` : null, p.cities.map((c) => c.name).join(" & ") || null]
        .filter(Boolean)
        .join(" · ")
    : "";
  return ogJpeg(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", padding: 72, background: OG.bg, color: OG.cream, fontFamily: OG.sans, position: "relative" }}>
        <div style={{ position: "absolute", right: -120, top: -160, width: 560, height: 560, borderRadius: 9999, background: OG.spark, opacity: 0.35, filter: "blur(90px)" }} />
        <Wordmark src={mark} size={56} />
        <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
          {p && <div style={{ fontSize: 26, letterSpacing: 4, textTransform: "uppercase", color: OG.brandSoft, fontWeight: 700 }}>Book with</div>}
          <div style={{ display: "block", fontFamily: OG.display, fontSize: 80, fontWeight: 500, lineHeight: 1.04, maxWidth: 1000, lineClamp: 2 }}>{p?.host.brandName ?? SITE_TAGLINE}</div>
          <div style={{ fontSize: 32, color: OG.muted }}>{line}</div>
        </div>
      </div>
    ),
    { ...size, fonts },
  );
}
