"use client";
import copyPt from "../../i18n/pt";
import { useState, type ReactElement } from "react";
import {
  DataTablePage,
  Dialog,
  DialogBackdrop,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogPortal,
  DialogTitle,
} from "@lazuli/ui";
import { trpc } from "~/lib/trpc";
import { useContractFilters } from "./contract-filters";
import { ContractConfirmationNotice } from "./contract-confirmation-notice";
import { ContractSetup } from "./contract-setup";
import { ContractsTable } from "./contracts-table";
import { ContractsToolbar } from "./contracts-toolbar";
import { emptyContractFields, type ContractFields } from "./contract-form-model";
import { useContractFormState, useContractOperation } from "./new-contract-state";
import styles from "./contract-setup.module.css";

export function NewContractDialog({
  open,
  onOpenChange,
  onCreated,
  initialFields,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: () => void;
  initialFields?: Partial<ContractFields>;
}): ReactElement {
  const state = useContractFormState(open, {
    initialFields: { ...emptyContractFields, ...initialFields },
    suggestFirstDue: true,
  });
  const operation = useContractOperation({ open, onOpenChange, onCreated, state });
  return (
    <Dialog open={open} onOpenChange={operation.close}>
      <DialogPortal>
        <div className={styles.dialogScope}>
          <DialogBackdrop />
          <DialogContent
            data-contract-dialog=""
            initialFocus={() =>
              state.popup.current?.querySelector<HTMLInputElement>('input[name="studentSearch"]') ??
              true
            }
          >
            <DialogHeader data-contract-header="">
              <DialogTitle>{copyPt.ledgerNewEnrollment}</DialogTitle>
              <DialogDescription className="sr-only">
                {copyPt.combineMonthlyAndMaterialAcquisition}
              </DialogDescription>
            </DialogHeader>
            <ContractSetup
              key={state.commandId.current}
              state={state}
              offer={operation.offer}
              pending={operation.pending}
              completeLabel="Criar contrato"
              reviewNotice={
                operation.confirmation && (
                  <ContractConfirmationNotice
                    confirmation={operation.confirmation}
                    terms={operation.terms}
                  />
                )
              }
              onComplete={operation.submit}
              onBack={() => operation.close(false)}
            />
          </DialogContent>
        </div>
      </DialogPortal>
    </Dialog>
  );
}

export function ContractsPage(): ReactElement {
  const filters = useContractFilters();
  const [creating, setCreating] = useState(false);
  const utils = trpc.useUtils();
  return (
    <>
      <DataTablePage
        title={copyPt.enrollments}
        className="sm:[&_[data-slot=data-table-page-toolbar]]:flex-nowrap [&_[data-slot=data-table-page-controls]]:min-w-0 [&_[data-slot=data-table-page-controls]]:flex-1 max-sm:[&_[data-slot=data-table-page-controls]]:basis-full"
        controls={<ContractsToolbar filters={filters} onNew={() => setCreating(true)} />}
      >
        <ContractsTable filters={filters} />
      </DataTablePage>
      <NewContractDialog
        open={creating}
        onOpenChange={setCreating}
        onCreated={() => void utils.finance.listEnrollments.invalidate()}
      />
    </>
  );
}
