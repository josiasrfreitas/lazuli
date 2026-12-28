import type { ReactElement } from "react";
import { Button } from "@lazuli/ui";
import { formatDateOnlyBR as date } from "~/lib/format";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { useStore } from "./store";
import styles from "./student-finance.module.css";

type Ledger = NonNullable<ReturnType<typeof useStore>["ledger"]>;
type Pending = Ledger["pending"][number];

const WHY: Record<Pending["reason"], string> = {
  SIMULTANEOUS_CONTRACTS: copyPt.ledgerPendingSimultaneous,
  CONTRACT_WITHOUT_DATES: copyPt.ledgerPendingUndated,
  CONTRACT_DATES_REVERSED: copyPt.ledgerPendingReversed,
  REGISTRATION_DELETED: copyPt.ledgerPendingDeleted,
  REGISTRATION_WAITING: copyPt.ledgerPendingWaiting,
  REGISTRATION_WITHOUT_CLASS: copyPt.ledgerPendingWaitingClass,
  DATES_REVERSED: copyPt.ledgerPendingClassReversed,
};

/** What nobody can link for certain, said in place of a guess, with the way to its contract. */
export function PendingLinks(): ReactElement | null {
  const { ledger, open } = useStore();
  if (!ledger || ledger.pending.length === 0) return null;
  const { enrollments, pending, unlinkedClasses } = ledger;
  const agreed = (id: string | undefined): Ledger["enrollments"][number] | undefined =>
    enrollments.find(({ contractId }) => id !== undefined && contractId === id);
  const nameOf = ({ kind, id }: Pending): string => {
    if (kind === "class") return `${unlinkedClasses.find((row) => row.id === id)?.name ?? ""}:`;
    const row = agreed(id);
    return row
      ? formatMessage(copyPt.ledgerPendingContract, date(row.start), date(row.end))
      : copyPt.ledgerPendingSomeContract;
  };
  return (
    <section aria-label={copyPt.ledgerPendingTitle} className={styles.pending}>
      <h2>{copyPt.ledgerPendingTitle}</h2>
      <ul>
        {pending.map((row) => {
          const contract = agreed(row.kind === "contract" ? row.id : row.contracts[0]);
          return (
            <li key={`${row.kind}:${row.id}:${row.reason}`}>
              <strong>{nameOf(row)}</strong> {WHY[row.reason]}
              {contract ? (
                <Button
                  onClick={() => open({ kind: "enrollment", id: contract.id })}
                  size="sm"
                  type="button"
                  variant="secondary"
                >
                  {copyPt.ledgerPendingSee}
                </Button>
              ) : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
