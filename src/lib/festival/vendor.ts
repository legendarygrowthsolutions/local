/**
 * Who runs a food stall: the business behind it, its tax and food-licence numbers, and who to call.
 * All optional. Set by the organiser; the contact person and phone never go to staff devices.
 */
export interface Vendor {
  /** Registered (legal) name of the business, as on its GST certificate. */
  businessName: string | null;
  gstin: string | null;
  /** FSSAI food licence or registration number (14 digits). */
  fssai: string | null;
  contactName: string | null;
  phone: string | null;
}

export const VENDOR_NAME_MAX = 120;
const CODE = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
/** State code, 10-character PAN, entity number, "Z", check character. */
const GSTIN_SHAPE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][0-9A-Z]Z[0-9A-Z]$/;

export const cleanGstin = (v: string) => v.replace(/[\s-]/g, "").toUpperCase();

/** The 15th character every GSTIN must end with, from its first 14 (Luhn mod 36). */
export function gstinCheckChar(first14: string): string {
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const p = CODE.indexOf(first14[i]) * (i % 2 ? 2 : 1);
    sum += Math.floor(p / 36) + (p % 36);
  }
  return CODE[(36 - (sum % 36)) % 36];
}

/** Why a GSTIN can't be right, or null when it is well formed. Says nothing about whether it is registered. */
export function gstinProblem(v: string): string | null {
  const g = cleanGstin(v);
  if (g.length !== 15) return "A GSTIN has 15 characters";
  if (!GSTIN_SHAPE.test(g)) return "That doesn't look like a GSTIN (e.g. 27AAPFU0939F1ZV)";
  const state = Number(g.slice(0, 2));
  if (state < 1 || state > 38) if (state !== 97 && state !== 99) return "The first two digits of a GSTIN are the state code";
  if (gstinCheckChar(g) !== g[14]) return "That GSTIN has a typo: its last character doesn't match the rest";
  return null;
}

export const fssaiProblem = (v: string) => (/^\d{14}$/.test(v.replace(/\s/g, "")) ? null : "An FSSAI number has 14 digits");
export const vendorPhoneProblem = (v: string) => (/^[6-9]\d{9}$/.test(v) ? null : "Enter a valid 10-digit mobile number");

/** Null when nothing was filled in. */
export function tidyVendor(v: Partial<Record<keyof Vendor, string | null | undefined>> | null | undefined): Vendor | null {
  if (!v) return null;
  const t = (s: string | null | undefined) => s?.trim() || null;
  const out: Vendor = {
    businessName: t(v.businessName),
    gstin: v.gstin?.trim() ? cleanGstin(v.gstin) : null,
    fssai: t(v.fssai)?.replace(/\s/g, "") ?? null,
    contactName: t(v.contactName),
    phone: t(v.phone),
  };
  return Object.values(out).some(Boolean) ? out : null;
}

/** What staff devices and reports may carry: no person, no phone. */
export const publicVendor = (v: Vendor | null): Vendor | null => tidyVendor(v && { ...v, contactName: null, phone: null });

/** "Sharma Foods LLP · GSTIN 27AAPFU0939F1ZV", or "" when neither is set. */
export const vendorLine = (v: Vendor | null) => [v?.businessName, v?.gstin && `GSTIN ${v.gstin}`].filter(Boolean).join(" · ");
