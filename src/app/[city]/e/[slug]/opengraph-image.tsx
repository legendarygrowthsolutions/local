import { getListingDetail } from "@/services/discover";
import { loadOgImage, OG, OG_SIZE, ogFonts, ogJpeg, ogWordmark, titleSize, Wordmark } from "@/lib/og";
import { SITE_NAME } from "@/lib/utils";
import { formatDate, formatRange, fromISO } from "@/lib/time";

export const size = OG_SIZE;
export const contentType = "image/jpeg";
export const alt = `Event on ${SITE_NAME}`;

/**
 * Share card for an event: its poster beside the title, date, venue and price, on the brand's dark ground.
 * Dates are absolute ("Sat, 12 Dec"), never "Today", because shared images are cached by the apps that show them.
 */
export default async function OgImage({ params }: { params: Promise<{ city: string; slug: string }> }) {
  const { city, slug } = await params;
  const d = await getListingDetail(city, slug).catch(() => null);
  const [fonts, img, mark] = await Promise.all([ogFonts(), loadOgImage(d?.listing.media[0]), ogWordmark()]);

  if (!d) {
    return ogJpeg(
      (
        <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", padding: 72, background: OG.bg, fontFamily: OG.sans }}>
          <Wordmark src={mark} size={56} />
          <div style={{ fontFamily: OG.display, fontSize: 84, fontWeight: 500, color: OG.cream }}>See you out there.</div>
        </div>
      ),
      { ...size, fonts },
    );
  }

  const { listing, card, sessions, template } = d;
  const first = sessions[0];
  const f = first ? fromISO(first.startsAt) : null;
  const single = sessions.length === 1 || template.schedule === "single";
  const when = f && single ? `${formatDate(f.ymd)} · ${formatRange(first.startsAt, first.endsAt)}` : card.whenLabel.replace(/^(Today|Tomorrow|Tonight) · /, f ? `${formatDate(f.ymd)} · ` : "");
  const kicker = `${d.subcategory?.name ?? d.category.singular} · ${d.city.name}`;
  const price = card.urgency === "Sold out" ? "Sold out" : card.priceFrom === null ? "Free entry" : `From ${card.priceLabel.replace(" onwards", "")}`;

  // Portrait posters sit as a card; wide covers fill the right side and fade into the ground.
  const portrait = img ? img.height / img.width > 1.05 : false;
  const cardH = 510;
  const cardW = img && portrait ? Math.round(Math.min(cardH / (img.height / img.width), 400)) : 0;
  // Width of the text column, padding included.
  const column = img ? (portrait ? 1200 - 72 - cardW - 24 : 640) : 1200;

  return ogJpeg(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", position: "relative", background: OG.bg, fontFamily: OG.sans, color: OG.cream }}>
        {/* Blurred-poster glow behind everything keeps each card on-palette for its event */}
        {img && portrait && (
          // eslint-disable-next-line jsx-a11y/alt-text
          <img src={img.src} width={1200} height={630} style={{ position: "absolute", inset: 0, width: 1200, height: 630, objectFit: "cover", opacity: 0.22, filter: "blur(40px)" }} />
        )}
        {img && !portrait && (
          <div style={{ position: "absolute", right: 0, top: 0, width: 640, height: 630, display: "flex" }}>
            {/* eslint-disable-next-line jsx-a11y/alt-text */}
            <img src={img.src} width={640} height={630} style={{ width: 640, height: 630, objectFit: "cover" }} />
            <div style={{ position: "absolute", inset: 0, display: "flex", backgroundImage: `linear-gradient(90deg, ${OG.bg} 0%, rgba(${OG.bgRgb},0.55) 30%, rgba(${OG.bgRgb},0) 60%)` }} />
          </div>
        )}
        {!img && <div style={{ position: "absolute", right: -120, top: -160, width: 560, height: 560, borderRadius: 9999, background: OG.spark, opacity: 0.35, filter: "blur(90px)" }} />}

        <div style={{ position: "relative", display: "flex", flexDirection: "column", justifyContent: "space-between", width: column, height: "100%", padding: "60px 72px" }}>
          <Wordmark src={mark} size={52} />

          <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
            <div style={{ fontSize: 24, fontWeight: 700, letterSpacing: 3, textTransform: "uppercase", color: OG.brandSoft }}>{kicker}</div>
            <div style={{ display: "block", fontFamily: OG.display, fontSize: titleSize(listing.title), fontWeight: 500, lineHeight: 1.06, letterSpacing: -0.5, lineClamp: 3 }}>{listing.title}</div>
            <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 6, fontSize: 28, fontWeight: 500, color: OG.muted }}>
              <div style={{ display: "flex" }}>{when}</div>
              <div style={{ display: "block", lineClamp: 1 }}>{`${listing.venueName}, ${d.area.name}`}</div>
            </div>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
            <div style={{ display: "flex", padding: "12px 22px", borderRadius: 16, background: card.urgency === "Sold out" ? OG.soldOut : OG.spark, color: card.urgency === "Sold out" ? OG.cream : OG.sparkInk, fontSize: 28, fontWeight: 700 }}>{price}</div>
          </div>
        </div>

        {img && portrait && (
          <div style={{ position: "absolute", right: 72, top: (630 - cardH) / 2, display: "flex", width: cardW, height: cardH, borderRadius: 28, overflow: "hidden", boxShadow: "0 24px 60px rgba(0,0,0,0.45)" }}>
            {/* eslint-disable-next-line jsx-a11y/alt-text */}
            <img src={img.src} width={cardW} height={cardH} style={{ width: cardW, height: cardH, objectFit: "cover" }} />
          </div>
        )}
      </div>
    ),
    { ...size, fonts },
  );
}
