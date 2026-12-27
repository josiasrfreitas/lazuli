"use client";

import { CheckCircle2, CircleAlert, Clock3 } from "lucide-react";
import type { ReactElement } from "react";

import { ContractConfirmationNotice } from "~/features/contracts/contract-confirmation-notice";
import { FirstDueNotice } from "~/features/contracts/first-due-notice";
import motion from "~/features/shared/form-motion.module.css";
import copyPt from "../../../../i18n/pt";
import type { EnrollmentModel } from "../new-student-dialog";
import type { ContractDraft } from "./contract-draft";
import frame from "./enrollment-modal.module.css";
import styles from "./review.module.css";
import { Facts } from "./summary";
import { blockersOf, enrollmentFacts, missingDocumentsText, pendingLater } from "./summary-model";

/** What is missing, the blocking problems first. */
function PendingReview({
  model,
  draft,
}: {
  model: EnrollmentModel;
  draft: ContractDraft;
}): ReactElement {
  const blockers = blockersOf(model, draft);
  const later = pendingLater(model);
  const documents = missingDocumentsText(model);
  const { fields } = model.contract;
  const { confirmation } = draft;
  const unconfirmed = confirmation !== null && confirmation.key !== model.terms.confirmedKey;
  return (
    <div className={styles.pending}>
      {blockers.length > 0 ? (
        <div className={`${styles.group} ${motion.enter}`} data-tone="blocking">
          <h3>
            <CircleAlert aria-hidden="true" className="size-4" />
            {copyPt.missingToFinish}
          </h3>
          <ul>
            {blockers.map((message) => (
              <li key={message}>{message}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {model.existingContract ? null : (
        <FirstDueNotice due={fields.billingFirstDueDate} fields={fields} />
      )}
      {confirmation ? (
        <ContractConfirmationNotice confirmation={confirmation} terms={model.terms} />
      ) : null}
      {!unconfirmed && blockers.length + later.length === 0 ? (
        <div className={`${styles.group} ${motion.enter}`} data-tone="clear">
          <h3>
            <CheckCircle2 aria-hidden="true" className="size-4" />
            {copyPt.readyToFinish}
          </h3>
          {documents ? <p>{documents}</p> : null}
        </div>
      ) : null}
      {later.length > 0 ? (
        <div className={styles.group}>
          <h3>
            <Clock3 aria-hidden="true" className="size-4" />
            {copyPt.youCanStayForAWhile}
          </h3>
          <ul>
            {later.map((item) => (
              <li key={item.id}>
                {item.label}
                <small>{item.detail}</small>
              </li>
            ))}
            {documents ? <li>{documents}</li> : null}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

/** The registration read as a document: the step on the left, its facts in line on the right. */
export function Review({
  model,
  draft,
}: {
  model: EnrollmentModel;
  draft: ContractDraft;
}): ReactElement {
  return (
    <div className={frame.review}>
      <PendingReview draft={draft} model={model} />
      <div className={frame.sheet}>
        {enrollmentFacts(model, draft).map((group) => (
          <section aria-label={group.title} key={group.title}>
            <h3>{group.title}</h3>
            <Facts facts={group.facts} only={group.title} />
          </section>
        ))}
      </div>
    </div>
  );
}
