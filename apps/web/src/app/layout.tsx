import copyPt from "../i18n/pt";
import type { Metadata } from "next";
import type { ReactNode } from "react";

import { THEME_BOOTSTRAP } from "~/lib/theme";
import { fontVariables } from "./fonts";
import { Providers } from "./providers";

import { LocaleProvider } from "~/i18n/locale";
import "./globals.css";

export const metadata: Metadata = {
  applicationName: "Lazuli",
  title: {
    default: copyPt.lazuliSchoolManagement,
    template: "%s | Lazuli",
  },
  description: copyPt.manageStudentsClassesTeachersAndFinancesInOnePlace,
  icons: {
    icon: [
      {
        url: "/brand/lazuli-symbol-small-mono-navy.svg",
        type: "image/svg+xml",
        media: "(prefers-color-scheme: light)",
      },
      {
        url: "/brand/lazuli-symbol-small-mono-white.svg",
        type: "image/svg+xml",
        media: "(prefers-color-scheme: dark)",
      },
    ],
  },
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: { children: ReactNode }): ReactNode {
  return (
    <html
      lang="pt-BR"
      className={`dark ${fontVariables}`}
      data-theme="dark"
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOTSTRAP }} />
      </head>
      <body>
        <LocaleProvider>
          <Providers>{children}</Providers>
        </LocaleProvider>
      </body>
    </html>
  );
}
