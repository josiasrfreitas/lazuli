"use client";
import { toastManager } from "@lazuli/ui";
import { trpc } from "~/lib/trpc";
import copyPt from "../../i18n/pt";
import { registeredMessage, type RegisteredPayment } from "./payment/registered-payment";

/** How long the confirmation waits for the screen before saying it is still updating. */
const LIST_WAIT_MS = 1500;

type Refresh = "updated" | "updating" | "failed";

function announce(payment: RegisteredPayment, refresh: Refresh): void {
  toastManager.add({
    title: registeredMessage(payment),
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
export function useAnnouncePayment(): (payment: RegisteredPayment) => Promise<void> {
  const utils = trpc.useUtils();
  return async (payment) => {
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
    announce(payment, first);
    // The payment was already announced; only the list is news.
    if (first === "updating" && (await refreshed) === "failed")
      toastManager.add({ title: copyPt.chargesCouldNotBeUpdated, type: "warning", timeout: 5000 });
  };
}
