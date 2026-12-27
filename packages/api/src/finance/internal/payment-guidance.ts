import { TRPCError } from "@trpc/server";

/** A receipt named by its ids, since two may have the same date and amount. */
export type GuidanceReceipt = {
  paymentEntryId: string;
  paymentAllocationId: string;
  date: string;
  /** How much of it to cancel, or what it still holds when there is nothing to cancel. */
  amountCents: number;
};

/** What to do about a payment that does not fit as asked, for the screen to act on. */
export type PaymentGuidance = {
  /**
   * CANCEL_RECEIPTS: cancel these parts, record this payment and enter the parts elsewhere.
   * RECORD_ELSEWHERE: the installment has no room; the amount goes to another one, same date.
   * INFORM_AMOUNT: already settled by a later receipt; the amount received is needed to go on.
   */
  code: "CANCEL_RECEIPTS" | "RECORD_ELSEWHERE" | "INFORM_AMOUNT";
  /** The amount to enter in another installment; null while the received amount is unknown. */
  amountCents: number | null;
  /** What still fits in this installment on the date. */
  fitsCents: number;
  receipts: GuidanceReceipt[];
};

/** The refusal in words, for people, with the same thing in data. */
export class PaymentGuidanceError extends TRPCError {
  readonly guidance: PaymentGuidance;

  constructor(message: string, guidance: PaymentGuidance) {
    super({ code: "BAD_REQUEST", message });
    this.guidance = guidance;
  }
}
