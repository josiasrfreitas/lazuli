import type { ReactElement } from "react";
import { Input } from "@lazuli/ui";
import { DISCOUNT_TITLE } from "@lazuli/validators";
import type { Charge } from "@lazuli/domain/student-ledger";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { Field } from "./inputs";
import { Asked, ReasonField, hasOwnDiscount, type Priced } from "./reason";

/** What staff called the discount of the charge itself; one from before titles has no name. */
export const ownTitle = (account: Priced): string | null =>
  account.charge.discountTitle ?? (hasOwnDiscount(account) ? copyPt.ledgerOneOffDiscount : null);
/** What staff called what its receipts left missing. */
export function forgivenTitle({ receipts, settled }: Charge): string | null {
  const titles = receipts.flatMap((row) => row.forgivenTitle ?? []);
  return settled?.forgiven && titles.length > 0 ? [...new Set(titles)].join(" + ") : null;
}

export type Titled = { title: string; reason: string };
/** Whether the title can be saved; only a discount from before titles may stay without one. */
export function titleGiven(title: string, isNeeded: boolean): boolean {
  const { length } = title.trim();
  return length >= DISCOUNT_TITLE.min || (length === 0 && !isNeeded);
}

/** What the discount is called, in the list, and why it was given, only for whoever opens it. */
export function DiscountWhy({
  value: { title, reason },
  asksReason = true,
  onChange,
}: {
  value: Titled;
  /** Off when the panel already asks why for something else, and one reason is enough. */
  asksReason?: boolean;
  onChange: (patch: Partial<Titled>) => void;
}): ReactElement {
  return (
    <Asked>
      <Field
        hint={formatMessage(copyPt.ledgerDiscountTitleWhere, DISCOUNT_TITLE.max)}
        label={copyPt.ledgerDiscountTitle}
        wide
      >
        {(id) => (
          <Input
            autoComplete="off"
            id={id}
            maxLength={DISCOUNT_TITLE.max}
            onChange={(event) => onChange({ title: event.target.value })}
            placeholder={copyPt.ledgerDiscountTitleExample}
            size="sm"
            value={title}
          />
        )}
      </Field>
      {asksReason ? (
        <ReasonField
          label={copyPt.ledgerDiscountReason}
          onChange={(text) => onChange({ reason: text })}
          optional
          value={reason}
        />
      ) : null}
    </Asked>
  );
}
