"use client";
import type { ReactElement } from "react";
import { saoPauloDateOnly } from "@lazuli/domain";
import type { FinanceInstallmentRow } from "@lazuli/validators";
import { chargeSubject } from "./charge-columns";
import type { ChargeEdit } from "./charge-rules";
import type { StudentContracts } from "./contract-line";
import { EditChargeDialog } from "./edit-charge-dialog";
import type { StudentFinanceState } from "./finance-logic";
import { InstallmentDialog } from "./installment-dialog";
import type { StudentProfile } from "./logic";
import { NewChargeDialog } from "./new-charge-dialog";
import { RemoveChargeDialog } from "./remove-charge-dialog";
import { contractById } from "./sell-book-model";

export type ChargeOverlay =
  | { kind: "new" }
  | { kind: "edit"; row: FinanceInstallmentRow; edit: ChargeEdit }
  | { kind: "remove"; row: FinanceInstallmentRow; removal: ChargeEdit }
  | null;

/** Create, change and remove one charge; which command each needs is already decided. */
export function ChargeDialogs({
  id,
  profile,
  state,
  contracts,
  charge,
  onSellBook,
  onClose,
}: {
  id: string;
  profile: StudentProfile | undefined;
  state: StudentFinanceState;
  contracts: StudentContracts;
  charge: ChargeOverlay;
  onSellBook: (contractId: string) => void;
  onClose: () => void;
}): ReactElement | null {
  const summary = state.summary.data;
  const today = summary?.asOf ?? saoPauloDateOnly(new Date());
  if (!charge) return null;
  if (charge.kind === "remove")
    return (
      <RemoveChargeDialog
        row={charge.row}
        name={chargeSubject(charge.row)}
        removal={charge.removal}
        onClose={onClose}
      />
    );
  if (charge.kind === "edit") {
    const { row, edit } = charge;
    if (edit.kind !== "installment")
      return (
        <EditChargeDialog
          studentId={id}
          name={chargeSubject(row)}
          {...{ row, edit, today, onClose }}
        />
      );
    const contract = contracts.contracts.find((item) => item.id === edit.contractId);
    return (
      <InstallmentDialog
        contract={{ id: edit.contractId, endsOn: contract?.endsOn ?? null }}
        {...{ row, today, onClose }}
      />
    );
  }
  return (
    <NewChargeDialog
      studentId={id}
      {...{ profile, today, onSellBook, onClose }}
      contracts={contracts.contracts}
      focus={contracts.selection.focus}
      knownPayer={state.data?.rows[0]?.payer}
      contractsWithFee={
        new Set(
          summary?.contracts
            .filter((row) => row.schedules.some((order) => order.kind === "ENROLLMENT_FEE"))
            .map((row) => row.id),
        )
      }
      bookContracts={
        new Set(
          summary?.contracts.filter((row) => contractById(summary, row.id)).map((row) => row.id),
        )
      }
    />
  );
}
