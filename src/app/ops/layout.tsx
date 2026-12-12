import type { Metadata } from "next";

export const metadata: Metadata = { title: { default: "Staff portal", template: "%s · Staff portal | local." }, robots: { index: false, follow: false } };

export default function OpsLayout({ children }: { children: React.ReactNode }) {
  return children;
}
