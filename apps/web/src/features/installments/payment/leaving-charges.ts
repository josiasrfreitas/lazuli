"use client";
import { useEffect, useState } from "react";
import type { PaymentFormState } from "./logic";
import type { PaymentReceipt } from "./payment-lines";

const LEAVE_MS = 180;

export type ShownReceipt = PaymentReceipt & {
  /** Charges already out of the payment, still closing on screen. */
  leaving: ReadonlySet<string>;
};
export type LeavingCharges = { shown: ShownReceipt[]; remove: (id: string) => void };

/** Taking a charge off counts at the click; only its row stays a moment, inert, to close. */
export function useLeavingCharges(
  receipts: PaymentReceipt[],
  dispatch: PaymentFormState["dispatch"],
): LeavingCharges {
  const [before, setBefore] = useState<PaymentReceipt[] | null>(null);
  useEffect(() => {
    if (!before) return;
    const timer = globalThis.setTimeout(() => {
      setBefore(null);
      focusAfterRemoval();
    }, LEAVE_MS);
    return () => globalThis.clearTimeout(timer);
  }, [before]);
  return {
    shown: withLeavingCharges(receipts, before ?? []),
    remove: (id) => {
      dispatch({ type: "remove", id });
      // Nothing is left to close around: the search takes the place of the only charge.
      if (receipts.flatMap((receipt) => receipt.lines).length === 1) focusAfterRemoval();
      else setBefore(receipts);
    },
  };
}

export function withLeavingCharges(
  receipts: PaymentReceipt[],
  before: PaymentReceipt[],
): ShownReceipt[] {
  const current = new Set(
    receipts.flatMap((receipt) => receipt.lines.map((line) => line.row.installmentId)),
  );
  const gone = (receipt: PaymentReceipt): PaymentReceipt["lines"] =>
    receipt.lines.filter((line) => !current.has(line.row.installmentId));
  const kept = receipts.map((receipt) => {
    const old = before.find((entry) => entry.commandId === receipt.commandId);
    const lines = [...receipt.lines];
    const left = old ? gone(old) : [];
    for (const line of left) lines.splice(old?.lines.indexOf(line) ?? 0, 0, line);
    return { ...receipt, lines, leaving: ids(left) };
  });
  const emptied = before.filter(
    (old) =>
      gone(old).length > 0 && !receipts.some((receipt) => receipt.commandId === old.commandId),
  );
  for (const old of emptied) {
    const lines = gone(old);
    kept.splice(before.indexOf(old), 0, { ...old, lines, leaving: ids(lines) });
  }
  return kept;
}

const ids = (lines: PaymentReceipt["lines"]): ReadonlySet<string> =>
  new Set(lines.map((line) => line.row.installmentId));

/** The pressed button went away with its row; the next thing to do takes the focus. */
function focusAfterRemoval(): void {
  globalThis.requestAnimationFrame(() => {
    const active = document.activeElement;
    // The dialog itself holds the focus when the control that had it is gone.
    if (active && active !== document.body && !active.matches('[data-slot="dialog-content"]'))
      return;
    const next =
      document.querySelector<HTMLInputElement>('input[name^="received-"]') ??
      document.querySelector<HTMLInputElement>('#register-payments input[name="search"]');
    next?.focus({ preventScroll: true });
  });
}
