"use client";
import { useState, type ReactElement } from "react";
import { RefreshCw } from "lucide-react";
import { useQueryState } from "nuqs";
import { Button } from "@lazuli/ui";
import copyPt from "../../../i18n/pt";
import { ContinuityDialog } from "~/features/continuity/continuity-dialog";
import styles from "./student-contract-renewal.module.css";

/** The contract's way into the same conversation the class starts. */
export function StudentContractRenewal({
  contracts,
  studentId,
  ready = true,
}: {
  studentId: string;
  contracts: { id: string }[];
  ready?: boolean;
}): ReactElement | null {
  const [open, setOpen] = useState(false);
  const [requestedId, setRequestedId] = useQueryState("renovarContrato");
  const requested = ready ? contracts.find(({ id }) => id === requestedId)?.id : undefined;
  if (contracts.length === 0) return null;
  return (
    <div className={styles.action}>
      <Button variant="primary" size="sm" onClick={() => setOpen(true)}>
        <RefreshCw aria-hidden="true" /> {copyPt.reEnrollment}
      </Button>
      {(open || requested) && (
        <ContinuityDialog
          studentId={studentId}
          contractId={requested}
          onClose={() => {
            setOpen(false);
            void setRequestedId(null);
          }}
        />
      )}
    </div>
  );
}
