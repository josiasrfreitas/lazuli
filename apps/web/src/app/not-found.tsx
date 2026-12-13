import copyPt from "../i18n/pt";
import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";

import { Button } from "@lazuli/ui";

import { StatusScreen } from "~/components/status-screen/status-screen";

export const metadata: Metadata = {
  title: copyPt.pageNotFound,
};

/**
 * Any address the app does not know, and any `notFound()` without a closer
 * boundary. It renders in the root layout, outside the shell, like `/403`, so
 * it reads the same whether or not the visitor is signed in; "/" then sends a
 * visitor without a session to the login.
 */
export default function NotFound(): ReactNode {
  return (
    <StatusScreen
      actions={
        <Button nativeButton={false} render={<Link href="/" />} size="lg">
          {copyPt.backToTop}
        </Button>
      }
      code="Erro 404"
      title={copyPt.pageNotFound}
    >
      {copyPt.theAddressMayBeIncorrectOrHaveBeenRemoved}
    </StatusScreen>
  );
}
