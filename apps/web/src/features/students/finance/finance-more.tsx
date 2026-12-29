"use client";
import { useState, type ReactElement } from "react";
import dynamic from "next/dynamic";
import { CreditCard, Ellipsis, Handshake, History, RotateCcw, type LucideIcon } from "lucide-react";
import { Button, Popover, PopoverClose, PopoverContent, PopoverTrigger } from "@lazuli/ui";
import { ledgerSummary } from "@lazuli/domain/student-ledger";
import copyPt from "../../../i18n/pt";
import { useStore } from "./store";
import styles from "./panel.module.css";

const TreatmentDialog = dynamic(() =>
  import("~/features/financial-treatments/treatment-dialog").then(
    (module) => module.TreatmentDialog,
  ),
);
const PaymentReversalDialog = dynamic(() =>
  import("../profile/payment-reversal-dialog").then((module) => module.PaymentReversalDialog),
);
const MethodDialog = dynamic(() => import("./method-dialog").then((module) => module.MethodDialog));
const FinanceHistoryWindow = dynamic(() =>
  import("../profile/finance-history-dialog").then((module) => module.FinanceHistoryWindow),
);

type Way = "negotiate" | "return" | "method" | "history";
type Item = { way: Way; label: string; icon: LucideIcon };

/** What is needed now and then, about the student's money as a whole and not about one charge. */
export function FinanceMore(): ReactElement {
  const { ledger, studentName, today } = useStore();
  const [way, setWay] = useState<Way | null>(null);
  const close = (): void => setWay(null);
  // Only overdue charges can be negotiated; without one the window would open empty.
  const late = ledger ? ledgerSummary(ledger, today).lateCount > 0 : false;
  const items: Item[] = [
    ...(late
      ? [{ way: "negotiate" as const, label: copyPt.negotiateInstallments, icon: Handshake }]
      : []),
    { way: "return", label: copyPt.cancelOrDelayReceipt, icon: RotateCcw },
    { way: "method", label: copyPt.ledgerNewMethod, icon: CreditCard },
    { way: "history", label: copyPt.financialHistory, icon: History },
  ];
  return (
    <>
      <Popover>
        <PopoverTrigger
          render={
            <Button
              aria-label={copyPt.otherActions}
              disabled={!ledger}
              size="icon-sm"
              title={copyPt.otherActions}
              variant="ghost"
            />
          }
        >
          <Ellipsis aria-hidden="true" />
        </PopoverTrigger>
        <PopoverContent align="end" size="menu">
          <div className="grid min-w-64 gap-0.5">
            {items.map(({ way: next, label, icon: Icon }) => (
              <PopoverClose
                className="flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-left text-control text-popover-foreground outline-none transition-colors hover:bg-accent focus-visible:bg-accent focus-visible:shadow-focus [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-muted-foreground"
                key={next}
                onClick={() => setWay(next)}
              >
                <Icon aria-hidden="true" /> {label}
              </PopoverClose>
            ))}
          </div>
        </PopoverContent>
      </Popover>
      {ledger && way ? (
        <Window onClose={close} studentId={ledger.studentId} studentName={studentName} way={way} />
      ) : null}
    </>
  );
}

function Window({
  way,
  studentId,
  studentName,
  onClose,
}: {
  way: Way;
  studentId: string;
  studentName: string;
  onClose: () => void;
}): ReactElement {
  if (way === "negotiate") return <TreatmentDialog {...{ onClose, studentId }} />;
  if (way === "return") return <PaymentReversalDialog {...{ onClose, studentId }} />;
  if (way === "method") return <MethodDialog onClose={onClose} />;
  return <FinanceHistoryWindow {...{ onClose, studentId, studentName }} />;
}

/** The same negotiation, opened from charges that are late. */
export function Negotiate({ chargeIds }: { chargeIds: string[] }): ReactElement {
  const { ledger } = useStore();
  const [opened, setOpened] = useState(false);
  return (
    <>
      <button className={styles.link} onClick={() => setOpened(true)} type="button">
        {copyPt.ledgerNegotiate}
      </button>
      {opened && ledger ? (
        <TreatmentDialog
          initialIds={chargeIds}
          onClose={() => setOpened(false)}
          studentId={ledger.studentId}
        />
      ) : null}
    </>
  );
}
