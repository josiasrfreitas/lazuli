"use client";
import { useState, type ReactElement } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { Button } from "@lazuli/ui";
import type { LedgerEnrollment } from "@lazuli/domain/student-ledger";
import { formatDateOnlyBR as date } from "~/lib/format";
import { trpc } from "~/lib/trpc";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { firstClassHref } from "~/features/continuity/class-links";
import { usePlannedClass } from "~/features/continuity/planned-class";
import type { ContractTab } from "../profile/contract-editor-dialog";
import { Line } from "./panel";
import { useLedger, useStore } from "./store";
import styles from "./panel.module.css";

const ContractEditorDialog = dynamic(() =>
  import("../profile/contract-editor-dialog").then((module) => module.ContractEditorDialog),
);
const NewContractDialog = dynamic(() =>
  import("~/features/contracts/contracts-page").then((module) => module.NewContractDialog),
);
const ContinuityDialog = dynamic(() =>
  import("~/features/continuity/continuity-dialog").then((module) => module.ContinuityDialog),
);

/** Opens the whole contract over its enrollment, whatever panel this is in. */
export function EditContract({
  enrollment: { id },
  tab,
  label,
}: {
  enrollment: LedgerEnrollment;
  tab: ContractTab;
  label: string;
}): ReactElement {
  const { open } = useStore();
  return (
    <Button
      className="w-fit"
      onClick={() => open({ kind: "enrollment", id, edit: tab })}
      size="sm"
      type="button"
      variant="secondary"
    >
      {label}
    </Button>
  );
}

/**
 * The terms, the dates and the installments of the whole contract, reviewed before they are saved.
 * It is a form of its own, so it stays out of the panels, which are forms too.
 */
export function ContractWindow(): ReactElement | null {
  const { open, target, today } = useStore();
  const { enrollments } = useLedger();
  const { id, edit } = target.kind === "enrollment" ? target : {};
  const enrollment = enrollments.find((row) => row.id === id);
  if (!edit || !enrollment?.contractId) return null;
  return (
    <ContractEditorDialog
      contractId={enrollment.contractId}
      name={formatMessage(copyPt.formatDateRange, date(enrollment.start), date(enrollment.end))}
      onClose={() => open({ kind: "enrollment", id: enrollment.id })}
      tab={edit}
      today={today}
    />
  );
}

/** The first contract of a period that has none. */
export function AgreeTuition(): ReactElement {
  const { studentName } = useStore();
  const { studentId } = useLedger();
  const utils = trpc.useUtils();
  const [opened, setOpened] = useState(false);
  return (
    <>
      <button className={styles.link} onClick={() => setOpened(true)} type="button">
        {copyPt.ledgerAgreeTuition}
      </button>
      {opened ? (
        <NewContractDialog
          initialFields={{ studentMode: "existing", studentId, studentName }}
          onCreated={() => {
            setOpened(false);
            void Promise.all([
              utils.finance.invalidate(),
              utils.students.invalidate(),
              utils.dashboard.invalidate(),
            ]);
          }}
          onOpenChange={setOpened}
          open
        />
      ) : null}
    </>
  );
}

/** Another class for who is in one; the first class is chosen where the studies are. */
export function ChangeClass({ some }: { some: boolean }): ReactElement {
  const { studentId } = useLedger();
  const [opened, setOpened] = useState(false);
  const planned = usePlannedClass(studentId, { enabled: !some });
  if (!some && planned)
    return (
      <Line label={formatMessage(copyPt.ledgerPlannedClass, planned.name)}>
        <Link className={styles.link} href={planned.href}>
          {copyPt.continuityReview}
        </Link>
      </Line>
    );
  if (!some)
    return (
      <Link className={styles.link} href={firstClassHref(studentId)}>
        {copyPt.ledgerChooseClass}
      </Link>
    );
  return (
    <>
      <button className={styles.link} onClick={() => setOpened(true)} type="button">
        {copyPt.renewalChangeRoom}
      </button>
      {opened ? (
        <ContinuityDialog
          kind="TRANSFER"
          onClose={() => setOpened(false)}
          studentId={studentId}
          title={copyPt.renewalChangeRoom}
        />
      ) : null}
    </>
  );
}
