"use client";
import { isCancelledError } from "@tanstack/react-query";
import { toastManager } from "@lazuli/ui";
import { trpc } from "~/lib/trpc";
import copyPt from "../../i18n/pt";
import { registeredMessage, type RegisteredPayment } from "./payment/registered-payment";

/** How long the confirmation waits for the screen before saying it is still updating. */
const LIST_WAIT_MS = 1500;

type Refresh = "updated" | "updating" | "failed";

/** The payment itself, or what the student's record wrote about it. */
type News = RegisteredPayment | string;

function announcePayment(payment: News, refresh: Refresh): void {
  toastManager.add({
    title: typeof payment === "string" ? payment : registeredMessage(payment),
    ...(refresh === "updating" && { description: copyPt.chargesAreStillUpdating }),
    ...(refresh === "failed" && { description: copyPt.chargesCouldNotBeUpdated }),
    type: refresh === "failed" ? "warning" : "success",
    timeout: 5000,
  });
}

/** The page, and the record's section: where "reload the page" still means this screen. */
function screen(): string {
  const { pathname, search } = globalThis.location;
  return `${pathname} ${new URLSearchParams(search).get("secao") ?? ""}`;
}

/**
 * Says the payment is in once the charges on screen show it. The payment is already saved, so a
 * slow or failed refresh never holds the confirmation back: it is named instead.
 */
export function useAnnouncePayment(): (payment: News) => Promise<void> {
  const utils = trpc.useUtils();
  async function refresh(): Promise<Refresh> {
    // Joins the refetch already under way, the payment dialog's.
    const join = { cancelRefetch: false, throwOnError: true };
    try {
      await Promise.all([
        utils.finance.installments.invalidate(undefined, undefined, join),
        utils.finance.studentBooks.invalidate(undefined, undefined, join),
        utils.finance.studentSummary.invalidate(undefined, undefined, join),
      ]);
    } catch (error) {
      // A later payment restarted the read: wait for that one.
      return isCancelledError(error) ? refresh() : "failed";
    }
    // React Query hands the new rows to the screen on the next tick.
    await new Promise((resolve) => setTimeout(resolve, 0));
    return "updated";
  }
  return async (payment) => {
    const startedOn = screen();
    const refreshed = refresh();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const first = await Promise.race([
      refreshed,
      new Promise<Refresh>((resolve) => {
        timer = setTimeout(() => resolve("updating"), LIST_WAIT_MS);
      }),
    ]);
    clearTimeout(timer);
    // On another screen only the payment is news: its charges are no longer in view.
    announcePayment(payment, screen() === startedOn ? first : "updated");
    if (first !== "updating" || (await refreshed) !== "failed" || screen() !== startedOn) return;
    // The payment was already confirmed: this one speaks only of the screen.
    toastManager.add({ title: copyPt.chargesCouldNotBeUpdated, type: "warning", timeout: 5000 });
  };
}
