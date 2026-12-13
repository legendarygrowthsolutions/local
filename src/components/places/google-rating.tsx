import { ArrowUpRight, ChevronDown, Star } from "lucide-react";
import { googlePlacesKey } from "@/lib/google-places";
import { getGoogleRating, type GoogleRatingData } from "@/services/places-google";

/**
 * A place's Google rating, review count and up to three reviews, live from Google Places (New) via a
 * ≤ 30-day cache (`getGoogleRating`). Server component.
 *
 * Renders nothing without GOOGLE_PLACES_API_KEY, without a matched Google place id, when Google has no
 * rating and no reviews, or on any error — it never breaks the page.
 *
 * Google's display rules (content shown without a Google map): a "Google Maps" text attribution in the
 * same, visually separated container (Roboto/sans-serif, 400, #5E5E5E, untranslated); each review with
 * its author's photo, name and profile link, and a link to the review on Google Maps; a note on how the
 * reviews are ordered. None of this goes into JSON-LD.
 */
export async function GoogleRating({ placeId, placeName }: { placeId: string | null; placeName: string }) {
  if (!placeId || !googlePlacesKey()) return null;
  let data: GoogleRatingData | null = null;
  try {
    data = await getGoogleRating(placeId);
  } catch {
    return null;
  }
  if (!data || (data.rating === null && !data.reviews.length)) return null;
  const mapsHref = data.googleMapsUri ?? `https://www.google.com/maps/place/?q=place_id:${encodeURIComponent(placeId)}`;

  return (
    <section aria-label={`Google Maps rating for ${placeName}`} className="rounded-2xl border border-line bg-surface p-3.5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        {data.rating !== null && (
          <span className="inline-flex items-center gap-1.5">
            <span className="text-lg font-semibold leading-none">{data.rating.toFixed(1)}</span>
            <Stars value={data.rating} />
          </span>
        )}
        {data.userRatingCount > 0 && (
          <span className="text-[13px] text-muted">
            {data.userRatingCount.toLocaleString("en-IN")} {data.userRatingCount === 1 ? "rating" : "ratings"}
          </span>
        )}
        <GoogleMapsAttribution className="ml-auto" />
      </div>

      {data.reviews.length > 0 && (
        <details className="group mt-2.5 border-t border-line pt-2.5">
          <summary className="flex cursor-pointer list-none items-center gap-1 text-[13px] font-semibold text-ink-2 hover:text-ink [&::-webkit-details-marker]:hidden">
            Read {data.reviews.length === 1 ? "a review" : `${data.reviews.length} reviews`} from Google Maps
            <ChevronDown className="size-4 transition-transform group-open:rotate-180" aria-hidden />
          </summary>
          <p className="mt-2 text-xs text-muted">Most relevant reviews, as ordered by Google Maps. Not checked by us.</p>
          <ul className="mt-2 flex flex-col gap-3">
            {data.reviews.map((r, i) => (
              <li key={i} className="flex gap-2.5">
                <AuthorPhoto name={r.author} src={r.authorPhotoUri} href={r.authorUri} />
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-x-2 text-[13px]">
                    {r.authorUri ? (
                      <a href={r.authorUri} target="_blank" rel="noopener noreferrer nofollow" className="font-semibold hover:underline">
                        {r.author}
                      </a>
                    ) : (
                      <span className="font-semibold">{r.author}</span>
                    )}
                    {r.rating !== null && <Stars value={r.rating} small />}
                    {r.relativeTime && <span className="text-muted">{r.relativeTime}</span>}
                  </p>
                  <p className="mt-0.5 line-clamp-4 whitespace-pre-line text-[13px] leading-relaxed text-ink-2">{r.text}</p>
                  {r.googleMapsUri && (
                    <a href={r.googleMapsUri} target="_blank" rel="noopener noreferrer nofollow" className="mt-0.5 inline-block text-xs font-semibold text-muted hover:text-ink hover:underline">
                      View on Google Maps
                    </a>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </details>
      )}

      <a
        href={mapsHref}
        target="_blank"
        rel="noopener noreferrer nofollow"
        className="mt-2.5 inline-flex items-center gap-1 text-[13px] font-semibold text-brand-ink hover:underline"
      >
        See on Google Maps <ArrowUpRight className="size-3.5" aria-hidden />
      </a>
    </section>
  );
}

/** Google's required text attribution: exactly "Google Maps", one line, never translated. */
function GoogleMapsAttribution({ className }: { className?: string }) {
  return (
    <span
      translate="no"
      className={`notranslate whitespace-nowrap text-xs ${className ?? ""}`}
      style={{ fontFamily: "Roboto, Arial, sans-serif", fontWeight: 400, color: "#5E5E5E" }}
    >
      Google Maps
    </span>
  );
}

function Stars({ value, small }: { value: number; small?: boolean }) {
  const size = small ? "size-3" : "size-4";
  const v = Math.max(0, Math.min(5, value));
  return (
    <span className="inline-flex items-center" role="img" aria-label={`${v.toFixed(1)} out of 5 stars`}>
      {[0, 1, 2, 3, 4].map((i) => {
        const fill = Math.max(0, Math.min(1, v - i));
        return (
          <span key={i} className={`relative ${size}`} aria-hidden>
            <Star className={`absolute inset-0 ${size} text-line-strong`} />
            {fill > 0 && (
              <span className="absolute inset-y-0 left-0 overflow-hidden" style={{ width: `${fill * 100}%` }}>
                <Star className={`${size} fill-amber-400 text-amber-400`} />
              </span>
            )}
          </span>
        );
      })}
    </span>
  );
}

function AuthorPhoto({ name, src, href }: { name: string; src: string | null; href: string | null }) {
  const img = src ? (
    // A plain <img>: Google-hosted avatars aren't in next.config's image allowlist.
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt={name} width={32} height={32} loading="lazy" referrerPolicy="no-referrer" className="size-8 rounded-full object-cover" />
  ) : (
    <span className="grid size-8 place-items-center rounded-full bg-tone-0 text-xs font-semibold text-brand-ink" aria-hidden>
      {name.trim().charAt(0).toUpperCase() || "G"}
    </span>
  );
  return (
    <span className="shrink-0">
      {href ? (
        <a href={href} target="_blank" rel="noopener noreferrer nofollow" tabIndex={-1} aria-hidden>
          {img}
        </a>
      ) : (
        img
      )}
    </span>
  );
}
