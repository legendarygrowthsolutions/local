/**
 * Ids in page addresses. Stored ids look like `l_winter_carnival` or `h_-F_ZdZCVvsGr`; addresses never show an
 * underscore, so a link carries the id with every `_` written as `-` (`/book/e/l-winter-carnival`).
 *
 * That can't be undone by rule (an id may hold both characters), so the page finds the row instead: see
 * `realId` in lib/url-id-server.ts. API paths (`/api/...`) keep the stored id.
 */
export const urlId = (id: string) => id.replaceAll("_", "-");

const SAFE = /^[A-Za-z0-9_-]{1,120}$/;

/** Every stored id an address id could stand for (each `-` may have been a `_`), or null when there are too many to list. */
export function idVariants(fromUrl: string, max = 1024): string[] | null {
  if (!SAFE.test(fromUrl)) return [];
  const parts = fromUrl.split(/[-_]/);
  const gaps = parts.length - 1;
  if (2 ** gaps > max) return null;
  const out: string[] = [];
  for (let mask = 0; mask < 2 ** gaps; mask++) {
    let s = parts[0];
    for (let i = 0; i < gaps; i++) s += (mask & (1 << i) ? "-" : "_") + parts[i + 1];
    out.push(s);
  }
  return out;
}

/** For ids with too many separators to list: a LIKE pattern where each separator matches any one character. */
export const idLikePattern = (fromUrl: string) => (SAFE.test(fromUrl) ? fromUrl.replace(/[-_]/g, "_") : null);

/** Page addresses whose next segment is an id. */
const ID_PAGE = /^(\/book\/(?:e|v|pay|done)\/|\/me\/bookings\/|\/ops\/|\/host\/listings\/|\/admin\/(?:blog|guides|imports)\/)([^/]+)(\/.*)?$/;

/** An old link that still shows the stored id (`/ops/l_winter_carnival/stats`) → the address it now lives at; null otherwise. */
export function hyphenPath(pathname: string): string | null {
  const m = ID_PAGE.exec(pathname);
  if (!m || !m[2].includes("_")) return null;
  return m[1] + urlId(m[2]) + (m[3] ?? "");
}
