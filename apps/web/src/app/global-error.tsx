"use client";
import copyPt from "../i18n/pt";
import * as Sentry from "@sentry/nextjs";
import { useEffect, type ReactElement } from "react";

import { ErrorScreen } from "~/components/status-screen/error-screen";
import { applyStoredTheme, THEME_BOOTSTRAP } from "~/lib/theme";
import { fontVariables } from "./fonts";

import { LocaleProvider } from "~/i18n/locale";
import "./globals.css";

/** Replaces the root layout, so it brings its own document, styles, fonts and theme. */
export default function GlobalError({
  error,
}: {
  error: Error & { digest?: string };
}): ReactElement {
  useEffect(() => {
    // Server render failures are captured by onRequestError with their original stack.
    if (!error.digest) Sentry.captureException(error);
  }, [error]);
  // The head script covers a server render; a client render does not run it.
  useEffect(applyStoredTheme, []);
  return (
    <html
      lang="pt-BR"
      className={`dark ${fontVariables}`}
      data-theme="dark"
      suppressHydrationWarning
    >
      <head>
        <title>{copyPt.somethingWentWrongLazuli}</title>
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOTSTRAP }} />
      </head>
      <body>
        <LocaleProvider>
          {/* The root layout failed, so only a full load can fetch the page again. */}
          <ErrorScreen
            digest={error.digest}
            placement="page"
            retry={() => {
              globalThis.location.reload();
            }}
          />
        </LocaleProvider>
      </body>
    </html>
  );
}
