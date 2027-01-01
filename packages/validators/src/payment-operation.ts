import { CARD_FEE_BEARERS } from "@lazuli/domain";
import { z } from "zod";
import { civilDateSchema } from "./civil-date.js";
import { paymentMethodSchema } from "./finance.js";

/** Most charges one registration takes, whatever the number of receipts. */
export const MAX_PAYMENT_INSTALLMENTS = 100;
const MAX_CENTS = 2_147_483_647;
export const MAX_THIRD_PARTY_NAME_LENGTH = 120;
const money = z.number().int().positive().max(MAX_CENTS);
const allocation = z.object({ installmentId: z.string().uuid(), amountCents: money }).strict();
/** A ceiling well above any real fine or interest on one installment (R$ 100.000,00). */
export const MAX_MANUAL_CHARGE_CENTS = 10_000_000;
const MAX_INTEREST_PCT = 1000;
const RATE_PRECISION = 10_000;
const chargeCents = z.number().int().min(0).max(MAX_MANUAL_CHARGE_CENTS);
/**
 * Fine and interest typed by staff for one installment when registering its payment. A typed zero
 * means none on this payment; an absent field leaves the contract's own rule.
 */
export const manualChargesSchema = z
  .object({
    lateFeeCents: chargeCents.optional(),
    interestCents: chargeCents.optional(),
    /** The percentage typed, when the interest came from one; kept next to its amount. */
    interestPct: z
      .number()
      .min(0)
      .max(MAX_INTEREST_PCT)
      .refine((value) => Math.round(value * RATE_PRECISION) / RATE_PRECISION === value, {
        message: "Use até quatro casas decimais nos juros.",
      })
      .optional(),
    /** Opt-in: grant the contract's punctuality discount even when overdue or paid late. */
    grantPunctualityDiscount: z.boolean().optional(),
    /** Forgive every fine and interest open on this receipt, with or without the discount. */
    forgiveCharges: z.boolean().optional(),
  })
  .strict();
export type ManualCharges = z.infer<typeof manualChargesSchema>;
export const paymentPreviewSchema = z
  .object({
    date: civilDateSchema,
    items: z
      .array(
        allocation.extend({
          amountCents: money.optional(),
          charges: manualChargesSchema.optional(),
        }),
      )
      .min(1)
      .max(MAX_PAYMENT_INSTALLMENTS),
  })
  .strict();
const PCT_PRECISION = 10_000;
const FULL_PCT = 100;
/** The card operator's fee on the books of a credit receipt, as agreed on screen. */
const cardFee = z
  .object({
    pct: z
      .number()
      .min(0)
      .lt(FULL_PCT)
      .refine((value) => Math.round(value * PCT_PRECISION) / PCT_PRECISION === value, {
        message: "Use até quatro casas decimais na taxa do cartão.",
      }),
    bearer: z.enum(CARD_FEE_BEARERS),
    feeCents: z.number().int().min(0).max(MAX_CENTS),
  })
  .strict();
export const paymentOperationSchema = z
  .object({
    operationId: z.string().uuid(),
    date: civilDateSchema,
    method: paymentMethodSchema,
    receipts: z
      .array(
        z
          .object({
            commandId: z.string().uuid(),
            payerId: z.string().uuid(),
            thirdPartyName: z.string().trim().min(1).max(MAX_THIRD_PARTY_NAME_LENGTH).optional(),
            amountCents: money,
            externalInstallments: z.number().int().min(1).max(MAX_CENTS).optional(),
            cardFee: cardFee.optional(),
            allocations: z
              .array(
                allocation.extend({
                  version: z.string().min(1),
                  charges: manualChargesSchema.optional(),
                }),
              )
              .min(1)
              .max(MAX_PAYMENT_INSTALLMENTS),
          })
          .strict(),
      )
      .min(1)
      .max(MAX_PAYMENT_INSTALLMENTS),
  })
  .strict()
  .superRefine((operation, context) => {
    if (operation.method === "PIX") return;
    for (const [index, receipt] of operation.receipts.entries()) {
      if (receipt.thirdPartyName)
        context.addIssue({
          code: "custom",
          path: ["receipts", index, "thirdPartyName"],
          message: "Informe o nome do terceiro apenas para pagamentos via Pix.",
        });
    }
  });
export type PaymentPreviewInput = z.infer<typeof paymentPreviewSchema>;
export type PaymentCardFee = z.infer<typeof cardFee>;
export type PaymentOperationInput = z.infer<typeof paymentOperationSchema>;
