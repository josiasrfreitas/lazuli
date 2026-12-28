"use client";
import { useEffect, type ReactElement } from "react";
import { InlineSkeleton } from "@lazuli/ui";
import type { LedgerEnrollment, LedgerFacts } from "@lazuli/domain/student-ledger";
import copyPt from "../../../i18n/pt";
import { ContractWindow } from "./enrollment-ways";
import { FinanceHeader } from "./finance-header";
import { InPlace } from "./header-place";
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
import { StoreProvider, useStore, type Target } from "./store";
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
  const { ledger, sheet } = useStore();
  const ready = ledger !== undefined;
  useMaterialLink();
  usePlaceLink();
  useEffect(() => {
    if (!ready) return;
    const wait = globalThis.setTimeout(preloadSheet, 0);
    return () => globalThis.clearTimeout(wait);
  }, [ready]);
  return (
    <div className={styles.page}>
      <InPlace>
        <FinanceHeader />
      </InPlace>
      <PendingLinks />
      <Halves />
      {ready ? <ContractWindow /> : null}
      {ready && sheet ? (
        <SheetFrame key={`${sheet.mode}:${sheet.enrollmentId ?? ""}`} target={sheet} />
      ) : null}
    </div>
  );
}

/** The list and, beside it, what is open; closed, the list has all of the room. */
function Halves(): ReactElement {
  const { ledger, target, picked } = useStore();
  const some = picked.length > 0;
  if (target.kind === "closed" && !some)
    return (
      <div className={styles.halves} data-alone>
        <Statement />
      </div>
    );
  const chosen = some || target.kind !== "home";
  const start = !chosen && ledger?.enrollments.length === 0;
  return (
    <div className={styles.halves}>
      <Statement />
      <aside
        aria-label={copyPt.ledgerTask}
        className={styles.side}
        data-chosen={chosen || undefined}
        data-start={start || undefined}
      >
        <Side />
      </aside>
    </div>
  );
}

type Adding = Extract<Target, { kind: "add" }>;
const addKey = ({ stageId, book, enrollmentId }: Adding): string =>
  `${stageId ?? String(book)}:${enrollmentId ?? ""}`;

/** The end of an enrollment, or the first class of one that has none. */
function periodPanel(enrollment: LedgerEnrollment, kind: "close" | "class"): ReactElement | null {
  if (kind === "close") return <ClosePanel enrollment={enrollment} key={enrollment.id} />;
  return enrollment.classes.length === 0 ? (
    <ClassPanel enrollment={enrollment} key={enrollment.id} />
  ) : null;
}

/** What was chosen on the left, while it is still there. */
function chosenPanel(
  { charges, enrollments }: LedgerFacts,
  { target, version }: { target: Target; version: number },
): ReactElement | null {
  if (target.kind === "add") return <AddPanel {...target} key={addKey(target)} />;
  if (target.kind === "log") return <LogPanel />;
  if (target.kind === "charge") {
    const charge = charges.find(({ id }) => id === target.id);
    return charge ? <ChargePanel charge={charge} key={`${charge.id}:${version}`} /> : null;
  }
  if (target.kind !== "close" && target.kind !== "class") return null;
  const enrollment = enrollments.find(({ id }) => id === target.id);
  return enrollment ? periodPanel(enrollment, target.kind) : null;
}

/** With nothing chosen, the one in course. */
function enrollmentPanel(
  { enrollments }: LedgerFacts,
  { target, version, today }: { target: Target; version: number; today: string },
): ReactElement {
  const chosen =
    target.kind === "enrollment" || target.kind === "class"
      ? enrollments.find(({ id }) => id === target.id)
      : undefined;
  const enrollment =
    chosen ??
    enrollments.findLast(({ endedOn, start }) => !endedOn && start <= today) ??
    enrollments.at(-1);
  if (!enrollment) return <StartPanel />;
  return <EnrollmentPanel enrollment={enrollment} key={`${enrollment.id}:${version}`} />;
}

/** Whatever is chosen on the left is answered here; with nothing chosen, the one in course. */
function Side(): ReactElement {
  const { ledger, target, picked, version, today, failure, sheet } = useStore();
  if (!ledger) return <WaitingSide />;
  if (!sheet && typeof failure === "object" && failure?.done)
    return <AlreadyPanel text={failure.text} />;
  if (picked.length > 0) return <ManyPanel ids={picked} key={`many:${version}`} />;
  return (
    chosenPanel(ledger, { target, version }) ?? enrollmentPanel(ledger, { target, version, today })
  );
}

function WaitingSide(): ReactElement {
  return (
    <div className={styles.waiting}>
      <InlineSkeleton className="h-5 w-40" shape="block" />
      {Array.from({ length: WAITING_FIELDS }, (_field, index) => (
        <InlineSkeleton className="h-8 w-full" key={index} shape="block" />
      ))}
    </div>
  );
}
