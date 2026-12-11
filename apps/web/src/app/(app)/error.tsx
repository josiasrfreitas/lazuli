"use client";
import * as Sentry from "@sentry/nextjs";
import { useEffect, type ReactNode } from "react";

import { ErrorScreen } from "~/components/status-screen/error-screen";

/** A page that fails inside the product keeps the shell and its navigation. */
export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}): ReactNode {
  useEffect(() => {
    // Server render failures are captured by onRequestError with their original stack.
    if (!error.digest) Sentry.captureException(error);
  }, [error]);
  return <ErrorScreen digest={error.digest} placement="inset" reset={reset} />;
}
