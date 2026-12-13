import type { Metadata } from "next";
import { SITE_NAME } from "@/lib/utils";

export const metadata: Metadata = { title: { default: "Staff portal", template: `%s · Staff portal | ${SITE_NAME}` }, robots: { index: false, follow: false } };

export default function OpsLayout({ children }: { children: React.ReactNode }) {
  return children;
}
