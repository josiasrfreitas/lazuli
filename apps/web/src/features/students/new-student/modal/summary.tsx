import type { ReactElement } from "react";

import { priceAfterDiscountCents } from "@lazuli/domain";
import { punctualityInput } from "~/features/contracts/contract-form-model";
import { formatBRLFromCents as money } from "~/lib/format";
import { formatMessage } from "../../../../i18n/format-message";
import copyPt from "../../../../i18n/pt";
import type { EnrollmentModel } from "../new-student-dialog";
import type { ContractDraft } from "./contract-draft";
import { Value } from "./fields";
import styles from "./summary.module.css";
import type { Fact } from "./summary-model";

/** `only` is the name already written as the title of the group: it stays for screen readers. */
export function Facts({ facts, only }: { facts: Fact[]; only?: string }): ReactElement {
  return (
    <dl className={styles.facts}>
      {facts.map((fact) => (
        <div key={fact.label}>
          <dt className={fact.label === only ? "sr-only" : undefined}>{fact.label}</dt>
          <dd>
            <Value>{fact.value}</Value>
            {fact.detail ? (
              <small>
                {fact.detail.split(" · ").map((piece) => (
                  <span key={piece}>{piece}</span>
                ))}
              </small>
            ) : null}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** Paying every tuition by its due date lowers the total; the books stay the same. */
function onTimeTotal(model: EnrollmentModel, draft: ContractDraft): number | null {
  const { fields } = model.contract;
  const offer = model.offer.data;
  if (!offer || !draft.preview || fields.scholarshipMode !== "NONE") return null;
  const rate = punctualityInput(fields).punctualityDiscountPct ?? offer.punctualityDiscountPct;
  if (!(rate > 0)) return null;
  const tuition = draft.preview.installments.reduce(
    (sum, { amountCents }) => sum + priceAfterDiscountCents(amountCents, rate),
    0,
  );
  return draft.totalCents - draft.tuitionCents + tuition;
}

export function Total({
  model,
  draft,
}: {
  model: EnrollmentModel;
  draft: ContractDraft;
}): ReactElement {
  const onTime = onTimeTotal(model, draft);
  // Without the tuition, the books alone would read as the total of the contract.
  const complete = Boolean(draft.preview) || model.contract.fields.scholarshipMode === "FULL";
  return (
    <div aria-live="polite" className={styles.total}>
      <span>{copyPt.contractGrandTotal}</span>
      <strong>
        <Value>{complete ? money(draft.totalCents) : copyPt.tbd}</Value>
      </strong>
      {onTime === null ? null : (
        <small>
          <Value>{formatMessage(copyPt.formatWhenPaidByTheDueDate, money(onTime))}</Value>
        </small>
      )}
    </div>
  );
}
