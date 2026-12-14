import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/** Always lowercase, even at the start of a sentence (brand playbook). */
export const SITE_NAME = "tonite";
export const SITE_TAGLINE = "See you out there.";
export const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";

/** The business behind the platform, as named in the terms, privacy policy and invoices. */
export const COMPANY = {
  legalName: "Legendary Growth Solutions LLP",
  city: "Nagpur",
  state: "Maharashtra",
  /** Contact for support and grievances. Set NEXT_PUBLIC_SUPPORT_EMAIL; defaults to support@ the site's domain. */
  email: process.env.NEXT_PUBLIC_SUPPORT_EMAIL ?? `support@${new URL(SITE_URL).hostname.replace(/^www\./, "")}`,
  phone: "+91 81608 92924",
  /**
   * Shown on /legal under "Who we are" when set. The Consumer Protection (E-Commerce) Rules, 2020 ask
   * for the registered address and a named grievance officer; fill these in before launch.
   */
  address: null as string | null,
  llpin: null as string | null,
  gstin: null as string | null,
  grievanceOfficer: null as { name: string; designation: string } | null,
};
