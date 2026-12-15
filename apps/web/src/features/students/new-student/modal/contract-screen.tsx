"use client";

import { Button, ToastAlert } from "@lazuli/ui";
import type { ReactElement } from "react";

import { ContractBooks } from "~/features/contracts/book-rows/contract-books";
import copyPt from "../../../../i18n/pt";
import type { EnrollmentModel } from "../new-student-dialog";
import { CONTRACT_GROUPS, type ContractDraft, type ContractGroup } from "./contract-draft";
import { TermSection, TuitionSection } from "./contract-sections";
import { PayerSection } from "./payer-section";

/** The contract cannot be priced without the conditions of the school. */
function OfferProblem({ model }: { model: EnrollmentModel }): ReactElement | null {
  const { offer } = model;
  if (offer.isPending || offer.data) return null;
  return offer.isError ? (
    <ToastAlert variant="destructive">
      {copyPt.couldNotLoadConditions}{" "}
      <Button onClick={() => offer.refetch()} type="button" variant="link">
        {copyPt.tryAgain2}
      </Button>
    </ToastAlert>
  ) : (
    <ToastAlert toastTimeout={0} variant="warning">
      {copyPt.setFinancialConditionsInSettingsToCreateTheContract}
    </ToastAlert>
  );
}

/**
 * The contract in four groups. The first three fold into a line to give their room to Material;
 * only the person folds them, and only a problem opens one by itself.
 */
export function ContractScreen({
  model,
  draft,
}: {
  model: EnrollmentModel;
  draft: ContractDraft;
}): ReactElement {
  const { folded, setFolded } = draft;
  const fold = (group: ContractGroup): { open: boolean; onToggle: () => void } => ({
    open: !folded.includes(group),
    onToggle: () =>
      setFolded((current) =>
        current.includes(group) ? current.filter((item) => item !== group) : [...current, group],
      ),
  });
  const allFolded = folded.length === CONTRACT_GROUPS.length;
  const props = { model, draft };
  return (
    <>
      <OfferProblem model={model} />
      <PayerSection {...props} fold={fold("payer")} />
      <TermSection {...props} fold={fold("term")} />
      <TuitionSection {...props} fold={fold("tuition")} />
      <ContractBooks
        attempted={draft.attempts > 0}
        books={draft.books}
        catalog={draft.catalog}
        error={model.contract.errors.materialBooks}
        onChange={draft.setBooks}
        onRoom={allFolded ? undefined : () => setFolded(() => CONTRACT_GROUPS)}
        onUndoRoom={allFolded ? () => setFolded(() => []) : undefined}
        period={draft.period}
        suggested={model.stageId}
      />
    </>
  );
}
