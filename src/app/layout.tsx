import type { Metadata, Viewport } from "next";
import { Bodoni_Moda, DM_Sans } from "next/font/google";
import { cookies } from "next/headers";
import { Suspense } from "react";
import { IntroSplash } from "@/components/ui/intro-splash";
import { V2Preloader } from "@/components/v2/preloader";
import { Providers } from "@/components/providers";
import { DesignProvider } from "@/components/design-context";
import { getDesign } from "@/lib/design-server";
import { getSessionUser } from "@/lib/session";
import { toPublicUser } from "@/services/users";
import { SITE_NAME, SITE_TAGLINE, SITE_URL } from "@/lib/utils";
import { FOLLOW_DEVICE_SCRIPT, INTRO_COOKIE, V2_INTRO_COOKIE, THEME_COLOR, THEME_COOKIE, savedTheme } from "@/lib/theme";
import "./globals.css";

// Variable fonts: one preloaded file per family instead of one per weight (faster LCP).
// Bodoni Moda carries headlines and the tagline (regular and italic); DM Sans carries everything else.
// The optical-size axis keeps the hairlines readable at smaller headline sizes.
const display = Bodoni_Moda({ variable: "--font-bodoni", subsets: ["latin"], style: ["normal", "italic"], axes: ["opsz"], display: "swap" });
const sans = DM_Sans({ variable: "--font-dm-sans", subsets: ["latin"], display: "swap" });

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: `${SITE_NAME} | ${SITE_TAGLINE}`, template: `%s | ${SITE_NAME}` },
  description: "Local plans, local people. Find events, supper clubs, open mics, workshops and sports near you, and book a spot in seconds.",
  applicationName: SITE_NAME,
  openGraph: { siteName: SITE_NAME, locale: "en_IN", type: "website" },
  twitter: { card: "summary_large_image" },
};

export async function generateViewport(): Promise<Viewport> {
  const theme = savedTheme((await cookies()).get(THEME_COOKIE)?.value);
  const base = { width: "device-width", initialScale: 1, viewportFit: "cover" } as const;
  if (theme) return { ...base, themeColor: THEME_COLOR[theme], colorScheme: theme };
  // No saved choice: the browser picks by the device setting, as the page itself does.
  return {
    ...base,
    colorScheme: "light dark",
    themeColor: [
      { media: "(prefers-color-scheme: light)", color: THEME_COLOR.light },
      { media: "(prefers-color-scheme: dark)", color: THEME_COLOR.dark },
    ],
  };
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const [user, design] = await Promise.all([getSessionUser(), getDesign()]);
  // A picked theme is a cookie, so the server sends the right colours on first paint. With no pick the
  // site follows the device: the server can't see that setting, so it sends dark and a tiny script in
  // <head> corrects it before anything is drawn (hence suppressHydrationWarning on <html>).
  const jar = await cookies();
  const theme = savedTheme(jar.get(THEME_COOKIE)?.value);
  return (
    <html lang="en-IN" data-theme={theme ?? "dark"} data-design={design} suppressHydrationWarning className={`${display.variable} ${sans.variable} h-full antialiased`}>
      {!theme && (
        <head>
          <script dangerouslySetInnerHTML={{ __html: FOLLOW_DEVICE_SCRIPT }} />
        </head>
      )}
      <body className="min-h-full">
        <Suspense>
          {design === "v2" ? <V2Preloader firstVisit={!jar.has(V2_INTRO_COOKIE)} /> : <IntroSplash firstVisit={!jar.has(INTRO_COOKIE)} />}
        </Suspense>
        <DesignProvider design={design}>
          <Providers initialUser={user ? toPublicUser(user) : null}>{children}</Providers>
        </DesignProvider>
      </body>
    </html>
  );
}
