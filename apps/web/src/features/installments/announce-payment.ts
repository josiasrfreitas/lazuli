"use client";
import { toastManager } from "@lazuli/ui";
import { trpc } from "~/lib/trpc";
import copyPt from "../../i18n/pt";

/** Says the payment is in only once the listed rows show it. */
export function useAnnouncePayment(): () => Promise<void> {
  const utils = trpc.useUtils();
  return async () => {
    // Joins the refetch the payment dialog has just started.
    await utils.finance.installments.invalidate(undefined, undefined, { cancelRefetch: false });
    // React Query hands the new rows to the table on the next tick.
    await new Promise((resolve) => setTimeout(resolve, 0));
    toastManager.add({ title: copyPt.paymentRegistered2, type: "success", timeout: 5000 });
  };
}
