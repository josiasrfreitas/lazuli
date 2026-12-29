import { useState, type ReactElement } from "react";
import type { LedgerEnrollment } from "@lazuli/domain/student-ledger";
import { Badge, Button, Popover, PopoverTrigger } from "@lazuli/ui";
import { RiskReasons, type ReasonCode } from "~/features/renewal-central/risk-reasons";
import copyPt from "../../../i18n/pt";
import { useLedger, useStore } from "./store";
import { enrollmentTitle } from "./texts";
import type { LedgerExtras } from "./use-ledger-saving";
import styles from "./panel.module.css";

type Mark = { risk: boolean; why?: NonNullable<LedgerExtras["risks"]>; after?: () => void };

/** Saved on its own, like in the class formation, which reads the same risk. */
function useRiskSave(enrollment: LedgerEnrollment): (mark: Mark) => void {
  const { save } = useStore();
  const ledger = useLedger();
  const { charges, enrollments } = ledger;
  const { id } = enrollment;
  return ({ risk, why, after }) => {
    const what = risk ? copyPt.atRisk : copyPt.renewalSignalRemoved;
    const text = `${enrollmentTitle(enrollment, ledger)}: ${what.toLowerCase()}`;
    const next = enrollments.map((row) => (row.id === id ? { ...row, risk } : row));
    save({ charges, enrollments: next }, { text, after, extras: why && { risks: why } });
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
          onClick={() => save({ risk: false })}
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
    save({
      risk: true,
      why: [{ enrollmentId: enrollment.id, reason, ...(reason === "OTHER" && { narrative }) }],
      after: () => setOpen(false),
    });
  return (
    <Popover onOpenChange={setOpen} open={open}>
      <PopoverTrigger render={<Button size="sm" type="button" variant="secondary" />}>
        {copyPt.signalExitRisk}
      </PopoverTrigger>
      <RiskReasons busy={saving} close={() => setOpen(false)} pick={pick} />
    </Popover>
  );
}
