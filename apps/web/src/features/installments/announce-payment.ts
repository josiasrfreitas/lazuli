"use client";
import { toastManager } from "@lazuli/ui";
import { trpc } from "~/lib/trpc";
import copyPt from "../../i18n/pt";

/** How long the confirmation waits for the screen before saying it is still updating. */
const LIST_WAIT_MS = 1500;

type Refresh = "updated" | "updating" | "failed";

function announce(refresh: Refresh): void {
  toastManager.add({
    title: copyPt.paymentRegistered2,
    ...(refresh === "updating" && { description: copyPt.chargesAreStillUpdating }),
    ...(refresh === "failed" && { description: copyPt.chargesCouldNotBeUpdated }),
    type: refresh === "failed" ? "warning" : "success",
    timeout: 5000,
  });
}

/**
 * Says the payment is in once the charges on screen show it. The payment is already saved, so a
 * slow or failed refresh never holds the confirmation back: it is named instead.
 */
export function useAnnouncePayment(): () => Promise<void> {
  const utils = trpc.useUtils();
  return async () => {
    // Joins the refetch the payment dialog has just started.
    const join = { cancelRefetch: false, throwOnError: true };
    const refreshed: Promise<Refresh> = Promise.all([
      utils.finance.installments.invalidate(undefined, undefined, join),
      utils.finance.studentBooks.invalidate(undefined, undefined, join),
      utils.finance.studentSummary.invalidate(undefined, undefined, join),
    ]).then(
      // React Query hands the new rows to the screen on the next tick.
      () => new Promise((resolve) => setTimeout(() => resolve("updated"), 0)),
      () => "failed",
    );
    let timer: ReturnType<typeof setTimeout> | undefined;
    const first = await Promise.race([
      refreshed,
      new Promise<Refresh>((resolve) => {
        timer = setTimeout(() => resolve("updating"), LIST_WAIT_MS);
      }),
    ]);
    clearTimeout(timer);
    announce(first);
    if (first === "updating" && (await refreshed) === "failed") announce("failed");
  };
}
