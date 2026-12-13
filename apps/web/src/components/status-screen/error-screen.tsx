"use client";
import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import Link from "next/link";
import type { ReactNode } from "react";

import { Button } from "@lazuli/ui";

import { StatusScreen } from "./status-screen";

/**
 * The 500 screen shared by the segment boundary and the global one. It shows
 * no error message or stack: only Next's digest, as a reference to quote.
 */
export function ErrorScreen({
  digest,
  placement,
  retry,
}: {
  digest: string | undefined;
  placement: "page" | "inset";
  /** Must fetch the page again: Next's `reset` alone re-renders a server failure unchanged. */
  retry: () => void;
}): ReactNode {
  return (
    <StatusScreen
      actions={
        <>
          <Button onClick={retry} size="lg">
            {copyPt.tryAgain2}
          </Button>
          <Button nativeButton={false} render={<Link href="/" />} size="lg" variant="secondary">
            {copyPt.backToTop}
          </Button>
        </>
      }
      code="Erro 500"
      footnote={
        digest === undefined ? undefined : formatMessage(copyPt.formatReferenceCode, digest)
      }
      placement={placement}
      title={copyPt.somethingWentWrong}
    >
      {copyPt.couldnTLoadPageTryAgainContactSchoolOffice}
    </StatusScreen>
  );
}
