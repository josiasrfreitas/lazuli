"use client";
import { toastManager } from "@lazuli/ui";
import { trpc } from "~/lib/trpc";
import { registeredMessage, type RegisteredPayment } from "./payment/registered-payment";

/** Says the payment is in only once the listed rows show it. */
export function useAnnouncePayment(): (payment: RegisteredPayment) => Promise<void> {
  const utils = trpc.useUtils();
  return async (payment) => {
    // Joins the refetch the payment dialog has just started.
    await utils.finance.installments.invalidate(undefined, undefined, { cancelRefetch: false });
    // React Query hands the new rows to the table on the next tick.
    await new Promise((resolve) => setTimeout(resolve, 0));
    toastManager.add({ title: registeredMessage(payment), type: "success", timeout: 5000 });
  };
}
