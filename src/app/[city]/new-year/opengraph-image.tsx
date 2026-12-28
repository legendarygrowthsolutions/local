import { loadOgImage, OG, OG_SIZE, ogFonts, ogJpeg, ogWordmark, Wordmark } from "@/lib/og";
import { SITE_NAME } from "@/lib/utils";
import { loadNewYearPage } from "@/services/time-pages";

export const size = OG_SIZE;
export const contentType = "image/jpeg";
export const alt = `New Year parties on ${SITE_NAME}`;

/** Share card for the New Year page: city, year and date beside up to two of the night's posters. */
export default async function OgImage({ params }: { params: Promise<{ city: string }> }) {
  const page = await loadNewYearPage((await params).city).catch(() => null);
  const covers = (page?.items ?? []).flatMap((c) => c.media.slice(0, 1)).slice(0, 4);
  const [fonts, mark, ...loaded] = await Promise.all([ogFonts(), ogWordmark(), ...covers.map((c) => loadOgImage(c))]);
  const posters = loaded.filter((p) => p !== null).slice(0, 2);
  return ogJpeg(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", justifyContent: "space-between", alignItems: "center", padding: "60px 72px", background: OG.bg, fontFamily: OG.sans, color: OG.cream }}>
        <div style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", width: posters.length ? 520 : 1000, height: "100%" }}>
          <Wordmark src={mark} size={52} />
          <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
            <div style={{ display: "block", fontFamily: OG.display, fontSize: 76, fontWeight: 500, lineHeight: 1.06 }}>{page ? `New Year parties in ${page.city.name}` : "New Year parties"}</div>
            {page && <div style={{ display: "flex", fontSize: 30, fontWeight: 500, color: OG.muted }}>{`31 December ${page.year - 1}`}</div>}
          </div>
          <div style={{ display: "flex" }}>
            <div style={{ display: "flex", padding: "12px 22px", borderRadius: 16, background: OG.spark, color: OG.sparkInk, fontSize: 28, fontWeight: 700 }}>{page && page.items.length > 1 ? `${page.items.length} events` : `See what's on`}</div>
          </div>
        </div>
        {posters.length > 0 && (
          <div style={{ display: "flex", gap: 20 }}>
            {posters.map((p, i) => (
              <div key={i} style={{ display: "flex", width: 236, height: 354, borderRadius: 24, overflow: "hidden" }}>
                {/* eslint-disable-next-line jsx-a11y/alt-text */}
                <img src={p.src} width={236} height={354} style={{ width: 236, height: 354, objectFit: "cover" }} />
              </div>
            ))}
          </div>
        )}
      </div>
    ),
    { ...size, fonts },
  );
}
