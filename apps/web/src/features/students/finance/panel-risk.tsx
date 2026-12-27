import { useState, type ReactElement } from "react";
import type { LedgerEnrollment } from "@lazuli/domain/student-ledger";
import { Badge, Button, Popover, PopoverTrigger } from "@lazuli/ui";
import { RiskReasons, type ReasonCode } from "~/features/renewal-central/risk-reasons";
import copyPt from "../../../i18n/pt";
import { useLedger, useStore } from "./store";
import { enrollmentTitle } from "./texts";
import type { LedgerExtras } from "./use-ledger-saving";
import styles from "./panel.module.css";

/** Saved on its own, like in the class formation, which reads the same risk. */
function useRiskSave({
  id,
  start,
}: LedgerEnrollment): (risk: boolean, after?: () => void, why?: LedgerExtras["risks"]) => void {
  const { save } = useStore();
  const { charges, enrollments } = useLedger();
  const title = enrollmentTitle({ start });
  return (risk, after, risks) => {
    const what = risk ? copyPt.atRisk : copyPt.renewalSignalRemoved;
    save(
      { charges, enrollments: enrollments.map((row) => (row.id === id ? { ...row, risk } : row)) },
      `${title}: ${what.toLowerCase()}`,
      after,
      risks && { risks },
    );
  };
}

/** `quiet` while the panel has something typed, which saving the risk would throw away. */
export function RiskSignal({
  enrollment,
  quiet,
}: {
  enrollment: LedgerEnrollment;
  quiet: boolean;
}): ReactElement | null {
  const { saving } = useStore();
  const save = useRiskSave(enrollment);
  if (!enrollment.risk) return null;
  return (
    <div className={styles.risk}>
      <Badge variant="warning">{copyPt.atRisk}</Badge>
      {quiet ? null : (
        <Button
          disabled={saving}
          onClick={() => save(false)}
          size="sm"
          type="button"
          variant="ghost"
        >
          {copyPt.renewalRemoveSignal}
        </Button>
      )}
    </div>
  );
}

/** Asks why, with the same reasons as the class formation. */
export function SignalRisk({ enrollment }: { enrollment: LedgerEnrollment }): ReactElement | null {
  const { saving } = useStore();
  const [open, setOpen] = useState(false);
  const save = useRiskSave(enrollment);
  if (enrollment.risk || enrollment.endedOn) return null;
  const pick = (reason: ReasonCode, narrative: string): void =>
    save(true, () => setOpen(false), [
      { enrollmentId: enrollment.id, reason, ...(reason === "OTHER" && { narrative }) },
    ]);
  return (
    <Popover onOpenChange={setOpen} open={open}>
      <PopoverTrigger render={<Button size="sm" type="button" variant="link" />}>
        {copyPt.signalRisk}
      </PopoverTrigger>
      <RiskReasons busy={saving} close={() => setOpen(false)} pick={pick} />
    </Popover>
  );
}
