"use client";
import { useEffect, type ReactElement } from "react";
import { accountOf, takesMoney } from "@lazuli/domain/student-ledger";
import {
  Button,
  InlineSkeleton,
  Sheet,
  SheetBackdrop,
  SheetContent,
  SheetPortal,
  SheetTitle,
} from "@lazuli/ui";
import { trpc } from "~/lib/trpc";
import { READ_ONLY, useStudentLedger } from "~/features/students/finance/logic";
import { ChargePanel } from "~/features/students/finance/panel-charge";
import { ReceivePanel } from "~/features/students/finance/panel-receive";
import { StoreProvider, useStore } from "~/features/students/finance/store";
import copyPt from "../../i18n/pt";
import { useAnnouncePayment } from "./announce-payment";
import styles from "./receive-sheet.module.css";

const WAITING_FIELDS = 5;
export type Received = { id: string; studentId: string; studentName: string };

/** Receiving exactly as on the student page, with the same suggestions, without leaving the list. */
export function ReceiveSheet({
  charge,
  onClose,
  onReceived,
  focusAfter,
}: {
  charge: Received;
  onClose: () => void;
  onReceived: () => void;
  focusAfter: () => HTMLElement | null;
}): ReactElement {
  const { studentId, studentName } = charge;
  const { saving, today, load } = useStudentLedger(studentId);
  return (
    <Sheet onOpenChange={(open) => !open && onClose()} open>
      <SheetPortal>
        <SheetBackdrop />
        <SheetContent className="p-0" finalFocus={focusAfter} showCloseButton={false}>
          <div className={styles.student}>
            <SheetTitle>{studentName}</SheetTitle>
          </div>
          <StoreProvider
            {...{ load, saving, studentName, today }}
            readOnly={READ_ONLY}
            start={{ kind: "charge", id: charge.id }}
          >
            <Receiving charge={charge} onClose={onClose} onReceived={onReceived} />
          </StoreProvider>
        </SheetContent>
      </SheetPortal>
    </Sheet>
  );
}

function Receiving({
  charge: { studentId, studentName },
  onClose,
  onReceived,
}: Pick<Parameters<typeof ReceiveSheet>[0], "charge" | "onClose" | "onReceived">): ReactElement {
  const { ledger, target, load, version } = useStore();
  const utils = trpc.useUtils();
  const announce = useAnnouncePayment();
  const closed = target.kind === "home";
  useEffect(() => {
    if (closed) onClose();
  }, [closed, onClose]);
  if (!ledger)
    return load.failed ? (
      <Failed onClose={onClose} onRetry={load.retry} text={copyPt.ledgerLoadFailed} />
    ) : (
      <Waiting />
    );
  const charge = ledger.charges.find(({ id }) => target.kind === "charge" && id === target.id);
  if (!charge)
    return closed ? <Waiting /> : <Failed onClose={onClose} text={copyPt.receivableGone} />;
  // Somebody else received it since the list was read: the page's own panel says so.
  if (!takesMoney(accountOf(ledger, charge)))
    return <ChargePanel charge={charge} key={`${charge.id}:${version}`} />;
  return (
    <ReceivePanel
      charge={charge}
      key={`${charge.id}:${version}`}
      onDone={() => {
        const saved = utils.finance.studentLedger.getData({ studentId });
        const text = saved?.changes.findLast(({ undone }) => !undone)?.text;
        void announce([studentName, text].filter(Boolean).join(" · "));
        onReceived();
      }}
    />
  );
}

function Failed({
  text,
  onClose,
  onRetry,
}: {
  text: string;
  onClose: () => void;
  onRetry?: () => void;
}): ReactElement {
  return (
    <div className={styles.failed} role="alert">
      <p>{text}</p>
      {onRetry ? (
        <Button onClick={onRetry} size="sm" variant="secondary">
          {copyPt.tryAgain}
        </Button>
      ) : null}
      <Button onClick={onClose} size="sm" variant="ghost">
        {copyPt.close}
      </Button>
    </div>
  );
}

function Waiting(): ReactElement {
  return (
    <div aria-busy className={styles.waiting}>
      {Array.from({ length: WAITING_FIELDS }, (_item, index) => (
        <InlineSkeleton className="h-8 w-full" key={index} shape="block" />
      ))}
    </div>
  );
}
