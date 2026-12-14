import { AppChrome } from "@/components/layout/app-chrome";

/** The blog sits outside any city, under the site's usual header and footer. */
export default function BlogLayout({ children }: { children: React.ReactNode }) {
  return <AppChrome>{children}</AppChrome>;
}
