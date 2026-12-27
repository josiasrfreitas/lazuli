"use client";
import type { ReactElement } from "react";
import { useQueryState } from "nuqs";
import { ContinuityAction } from "~/features/continuity/continuity-action";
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
  const [requestedId, setRequestedId] = useQueryState("renovarContrato");
  const requested = ready ? contracts.find(({ id }) => id === requestedId)?.id : undefined;
  if (contracts.length === 0) return null;
  return (
    <div className={styles.action}>
      <ContinuityAction
        studentId={studentId}
        requestedContractId={requested}
        onClose={() => void setRequestedId(null)}
        variant="primary"
      />
    </div>
  );
}
