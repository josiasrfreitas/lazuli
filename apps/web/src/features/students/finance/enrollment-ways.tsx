"use client";
import { useState, type ReactElement } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useQueryState } from "nuqs";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { useLedger, useStore } from "./store";
import styles from "./panel.module.css";

const ContinuityDialog = dynamic(() =>
  import("~/features/continuity/continuity-dialog").then((module) => module.ContinuityDialog),
);

/** The contract in the sheet that creates one, filled with what is on record. */
export function EditContract({
  enrollmentId,
  label,
  name,
  onOpen,
}: {
  enrollmentId: string;
  label: string;
  /** The whole of it, where the title beside the button already says a part. */
  name?: string;
  /** What this panel does before it. */
  onOpen?: () => void;
}): ReactElement {
  const { openSheet } = useStore();
  return (
    <button
      aria-label={name}
      className={styles.link}
      onClick={() => {
        onOpen?.();
        openSheet({ mode: "fix", enrollmentId });
      }}
      type="button"
    >
      {label}
    </button>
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
      {copyPt.ledgerAgreeInstallments}
    </button>
  );
}

/** The conditions and the file of this very contract, in force, past or still to start. */
export function OpenContract({ contractId }: { contractId: string }): ReactElement {
  const [, show] = useQueryState("detalhesContrato");
  return (
    <button
      aria-label={copyPt.ledgerOpenContract}
      className={styles.link}
      onClick={() => void show(contractId)}
      type="button"
    >
      {copyPt.ledgerOpenAndDownload}
    </button>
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
  if (!some)
    return (
      <button
        className={styles.link}
        onClick={() => open({ kind: "class", id: enrollmentId })}
        type="button"
      >
        {copyPt.chooseClass}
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
