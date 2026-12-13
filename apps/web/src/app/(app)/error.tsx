"use client";
import copyPt from "../../i18n/pt";
import * as Sentry from "@sentry/nextjs";
import { useRouter } from "next/navigation";
import { useEffect, useTransition, type ReactNode } from "react";

import { ErrorScreen } from "~/components/status-screen/error-screen";
import { applyStoredTheme } from "~/lib/theme";

/** A page that fails inside the product keeps the shell and its navigation. */
export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}): ReactNode {
  const router = useRouter();
  const [, startTransition] = useTransition();
  useEffect(() => {
    // Server render failures are captured by onRequestError with their original stack.
    if (!error.digest) Sentry.captureException(error);
  }, [error]);
  // A server failure makes Next render the whole document on the client, where the head script
  // that applies the saved theme does not run.
  useEffect(applyStoredTheme, []);
  // `reset` alone re-renders the failed server payload; refresh fetches it again first.
  const retry = (): void => {
    startTransition(() => {
      router.refresh();
      reset();
    });
  };
  return (
    <>
      <title>{copyPt.somethingWentWrongLazuli}</title>
      <ErrorScreen digest={error.digest} placement="inset" retry={retry} />
    </>
  );
}
