"use client";

import { Alert, AlertDescription } from "@lazuli/ui/components/alert";
import { Button } from "@lazuli/ui/components/button";
import { cn } from "@lazuli/ui/lib/utils";
import { Component, type ReactElement, type ReactNode } from "react";

import copyPt from "../../i18n/pt";
import motion from "../catalog-blocks/motion.module.css";

/** A short notice in the flow of the answer, with the way to ask again when there is one. */
export function Notice({
  message,
  onRetry,
  retryDisabled = false,
  failed = false,
}: {
  message: string;
  onRetry?: (() => void) | undefined;
  retryDisabled?: boolean;
  failed?: boolean;
}): ReactElement {
  return (
    <div className={motion.enter}>
      <Alert
        className={cn(
          "flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3",
          !failed && "bg-card",
        )}
        role={failed ? "alert" : "note"}
        variant={failed ? "destructive" : "neutral"}
      >
        <AlertDescription className="mt-0 min-w-0">{message}</AlertDescription>
        {onRetry ? (
          <Button disabled={retryDisabled} onClick={onRetry} size="sm" variant="secondary">
            {copyPt.tryAgain}
          </Button>
        ) : null}
      </Alert>
    </div>
  );
}

/** Keeps an error while drawing one part from taking the rest of the answer with it. */
export class PartBoundary extends Component<
  { message: string; children: ReactNode },
  { failed: boolean }
> {
  override state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  override render(): ReactNode {
    return this.state.failed ? <Notice message={this.props.message} /> : this.props.children;
  }
}
