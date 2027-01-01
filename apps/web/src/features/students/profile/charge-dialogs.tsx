"use client";
import type { ReactElement } from "react";
import { saoPauloDateOnly } from "@lazuli/domain";
import type { FinanceInstallmentRow } from "@lazuli/validators";
import { chargeSubject } from "./charge-columns";
import type { ChargeKind } from "./charge-form-model";
import type { ChargeEdit } from "./charge-rules";
import type { StudentContracts } from "./contract-line";
import { EditChargeDialog } from "./edit-charge-dialog";
import type { StudentFinanceState } from "./finance-logic";
import type { StudentProfile } from "./logic";
import { NewChargeDialog, type NewChargeProps } from "./new-charge-dialog";

export type ChargeOverlay =
  | { kind: "new"; charge?: ChargeKind }
  | { kind: "edit"; row: FinanceInstallmentRow; edit: ChargeEdit }
  | null;

/** Create or change one charge; which command each needs is already decided. */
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
  onSellBook: NewChargeProps["onSellBook"];
  onClose: () => void;
}): ReactElement | null {
  const summary = state.summary.data;
  const today = summary?.asOf ?? saoPauloDateOnly(new Date());
  if (!charge) return null;
  if (charge.kind === "edit") {
    const { row, edit } = charge;
    return (
      <EditChargeDialog
        studentId={id}
        name={chargeSubject(row)}
        {...{ row, edit, today, onClose }}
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
      initialKind={charge.charge}
    />
  );
}
