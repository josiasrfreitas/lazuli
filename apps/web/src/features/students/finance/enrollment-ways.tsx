"use client";
import { useState, type ReactElement } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useQueryState } from "nuqs";
import { Button } from "@lazuli/ui";
import type { LedgerEnrollment } from "@lazuli/domain/student-ledger";
import { formatDateOnlyBR as date } from "~/lib/format";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { usePlannedClass } from "~/features/continuity/planned-class";
import type { ContractTab } from "../profile/contract-editor-dialog";
import { useLedger, useStore } from "./store";
import styles from "./panel.module.css";

const ContractEditorDialog = dynamic(() =>
  import("../profile/contract-editor-dialog").then((module) => module.ContractEditorDialog),
);
const ContinuityDialog = dynamic(() =>
  import("~/features/continuity/continuity-dialog").then((module) => module.ContinuityDialog),
);

/** Opens the whole contract, whatever panel this is in. */
export function EditContract({
  enrollment: { id },
  tab,
  label,
  onOpen,
}: {
  enrollment: LedgerEnrollment;
  tab: ContractTab;
  label: string;
  /** What this panel does before it. */
  onOpen?: () => void;
}): ReactElement {
  const { openContract } = useStore();
  return (
    <Button
      className="w-fit"
      onClick={() => {
        onOpen?.();
        openContract({ enrollmentId: id, tab });
      }}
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
  const { contract, openContract, today } = useStore();
  const { enrollments } = useLedger();
  const enrollment = enrollments.find((row) => row.id === contract?.enrollmentId);
  if (!contract || !enrollment?.contractId) return null;
  return (
    <ContractEditorDialog
      contractId={enrollment.contractId}
      name={formatMessage(copyPt.formatDateRange, date(enrollment.start), date(enrollment.end))}
      onClose={() => openContract(null)}
      tab={contract.tab}
      today={today}
    />
  );
}

/** The first contract of a period that has none, in the sheet that writes it to this enrollment. */
export function AgreeTuition({ enrollmentId }: { enrollmentId: string }): ReactElement {
  const { openSheet } = useStore();
  return (
    <button
      className={styles.link}
      onClick={() => openSheet({ mode: "new", enrollmentId, combine: true })}
      type="button"
    >
      {copyPt.ledgerAgreeTuition}
    </button>
  );
}

/** The conditions and the file of this very contract, in force, past or still to start. */
export function OpenContract({ contractId }: { contractId: string }): ReactElement {
  const [, show] = useQueryState("detalhesContrato");
  return (
    <Button onClick={() => void show(contractId)} size="sm" type="button" variant="secondary">
      {copyPt.ledgerOpenContract}
    </Button>
  );
}

/** The class the formation already holds for the student, looked at and changed there. */
export function PlannedClass({ name, href }: { name: string; href: string }): ReactElement {
  return (
    <>
      <p>{formatMessage(copyPt.ledgerPlannedClass, name)}</p>
      <Link className={styles.link} href={href}>
        {copyPt.viewProposal}
      </Link>
    </>
  );
}

/** Another class for who is in one, or the first class of this enrollment. */
export function ChangeClass({
  enrollmentId,
  some,
}: {
  enrollmentId: string;
  some: boolean;
}): ReactElement {
  const { studentId } = useLedger();
  const { open } = useStore();
  const [opened, setOpened] = useState(false);
  const planned = usePlannedClass(studentId, { enabled: !some });
  if (!some && planned) return <PlannedClass {...planned} />;
  if (!some)
    return (
      <button
        className={styles.link}
        onClick={() => open({ kind: "class", id: enrollmentId })}
        type="button"
      >
        {copyPt.ledgerChooseClass}
      </button>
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
