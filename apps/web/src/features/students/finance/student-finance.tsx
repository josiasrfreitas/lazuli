"use client";
import { useEffect, type ReactElement } from "react";
import { InlineSkeleton } from "@lazuli/ui";
import type { LedgerEnrollment } from "@lazuli/domain/student-ledger";
import copyPt from "../../../i18n/pt";
import { ContractWindow } from "./enrollment-ways";
import { FinanceHeader } from "./finance-header";
import { READ_ONLY, useStudentLedger } from "./logic";
import { useMaterialLink, usePlaceLink } from "./material-link";
import { AddPanel } from "./panel-add";
import { AlreadyPanel } from "./panel-already";
import { ChargePanel } from "./panel-charge";
import { ClassPanel } from "./panel-class";
import { ClosePanel } from "./panel-close";
import { EnrollmentPanel, StartPanel } from "./panel-enrollment";
import { LogPanel } from "./panel-log";
import { ManyPanel } from "./panel-many";
import { PendingLinks } from "./pending-links";
import { SheetFrame, preloadSheet } from "./sheet-frame";
import { Statement } from "./statement";
import { StoreProvider, useStore } from "./store";
import styles from "./student-finance.module.css";

const WAITING_FIELDS = 5;

/**
 * The person writes a fact in the panel, the list shows its consequence in pencil, and one button
 * makes it permanent. Everything before the button happens in the browser.
 */
export function StudentFinance({
  studentId,
  studentName,
}: {
  studentId: string;
  studentName: string;
}): ReactElement {
  const { saving, today, load } = useStudentLedger(studentId);
  return (
    <StoreProvider {...{ load, saving, studentName, today }} readOnly={READ_ONLY} key={studentId}>
      <Workspace />
    </StoreProvider>
  );
}

function Workspace(): ReactElement {
  const { ledger, sheet, target, picked } = useStore();
  const ready = ledger !== undefined;
  const chosen = target.kind !== "home" || picked.length > 0;
  const start = ledger?.enrollments.length === 0;
  useMaterialLink();
  usePlaceLink();
  useEffect(() => {
    if (!ready) return;
    const wait = globalThis.setTimeout(preloadSheet, 0);
    return () => globalThis.clearTimeout(wait);
  }, [ready]);
  return (
    <div className={styles.page}>
      <FinanceHeader />
      <PendingLinks />
      <div className={styles.halves}>
        <Statement />
        <aside
          aria-label={copyPt.ledgerTask}
          className={styles.side}
          data-chosen={chosen || undefined}
          data-start={(start && !chosen) || undefined}
        >
          <Side />
        </aside>
      </div>
      {ready ? <ContractWindow /> : null}
      {ready && sheet ? (
        <SheetFrame key={`${sheet.mode}:${sheet.enrollmentId ?? ""}`} target={sheet} />
      ) : null}
    </div>
  );
}

/** Whatever is chosen on the left is answered here; with nothing chosen, the one in course. */
function Side(): ReactElement {
  const { ledger, target, picked, version, today, failure, sheet } = useStore();
  if (!ledger) return <WaitingSide />;
  if (!sheet && typeof failure === "object" && failure?.done)
    return <AlreadyPanel text={failure.text} />;
  const { charges, enrollments } = ledger;
  const byId = (id: string): LedgerEnrollment | undefined =>
    enrollments.find((item) => item.id === id);
  if (picked.length > 0) return <ManyPanel ids={picked} key={`many:${version}`} />;
  if (target.kind === "add")
    return (
      <AddPanel
        book={target.book}
        enrollmentId={target.enrollmentId}
        key={`${target.stageId ?? String(target.book)}:${target.enrollmentId ?? ""}`}
        stageId={target.stageId ?? null}
      />
    );
  if (target.kind === "log") return <LogPanel />;
  if (target.kind === "charge") {
    const charge = charges.find(({ id }) => id === target.id);
    if (charge) return <ChargePanel charge={charge} key={`${charge.id}:${version}`} />;
  }
  if (target.kind === "close") {
    const enrollment = byId(target.id);
    if (enrollment) return <ClosePanel enrollment={enrollment} key={enrollment.id} />;
  }
  if (target.kind === "class") {
    const enrollment = byId(target.id);
    if (enrollment?.classes.length === 0)
      return <ClassPanel enrollment={enrollment} key={enrollment.id} />;
  }
  const chosen =
    target.kind === "enrollment" || target.kind === "class" ? byId(target.id) : undefined;
  const enrollment =
    chosen ??
    enrollments.findLast(({ endedOn, start }) => !endedOn && start <= today) ??
    enrollments.at(-1);
  if (!enrollment) return <StartPanel />;
  return (
    <EnrollmentPanel
      closable={chosen !== undefined && (enrollments.length > 1 || "narrow")}
      enrollment={enrollment}
      key={`${enrollment.id}:${version}`}
    />
  );
}

function WaitingSide(): ReactElement {
  return (
    <div className={styles.waiting}>
      <InlineSkeleton className="h-5 w-40" shape="block" />
      {Array.from({ length: WAITING_FIELDS }, (_, index) => (
        <InlineSkeleton className="h-8 w-full" key={index} shape="block" />
      ))}
    </div>
  );
}
