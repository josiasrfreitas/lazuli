import type { ReactElement } from "react";
import {
  accountOf,
  addDays,
  baseOf,
  expectedOn,
  type AgreedFees,
  type LedgerFacts,
  type StandingFees,
} from "@lazuli/domain/student-ledger";
import { formatBRLFromCents as money, formatDateOnlyBR as date } from "~/lib/format";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { Check } from "./check";
import styles from "./panel.module.css";
import { plural, shareText } from "./texts";
import type { ReceiptForm } from "./use-receipt";

const MONTH = 30;
const days = new Intl.ListFormat("pt-BR");
type Asked = Pick<AgreedFees, "lateFee" | "interest" | "interestKept">;
/** "multa de R$ 5,00 (2%) e juros de R$ 10,00 (4%) por mês"; the share only where it is read. */
function agreedWords({ lateFee, interest, interestKept }: Asked, base: number | null): string {
  const amount = (cents: number): string => {
    const share = shareText(cents, base);
    return share
      ? formatMessage(copyPt.deleteStudentFormatCharges, money(cents), share)
      : money(cents);
  };
  if (interestKept) return formatMessage(copyPt.ledgerFeesNextFeeAlone, amount(lateFee));
  if (interest === 0) return formatMessage(copyPt.ledgerFeesNextOnlyFee, amount(lateFee));
  return lateFee === 0
    ? formatMessage(copyPt.ledgerFeesNextOnlyInterest, amount(interest))
    : formatMessage(copyPt.ledgerFeesNextBoth, amount(lateFee), amount(interest));
}

/** What the first of them asks a month after its due date, before and with the new agreement. */
function effectWords({ base, next }: ReceiptForm, { rows }: AgreedFees): string {
  const [first] = rows;
  const last = rows.at(-1);
  if (!first || !last || !next) return "";
  const askedIn = (ledger: LedgerFacts): number => {
    const row = ledger.charges.find(({ id }) => id === first.id) ?? first;
    return expectedOn(accountOf(ledger, row), addDays(first.due, MONTH)).total;
  };
  const which =
    rows.length === 1
      ? formatMessage(copyPt.ledgerFeesNextReachOne, date(first.due))
      : formatMessage(copyPt.ledgerFeesNextReachMany, rows.length, date(last.due));
  const effect = formatMessage(
    copyPt.ledgerFeesNextEffect,
    date(first.due),
    money(askedIn(base)),
    money(askedIn(next)),
  );
  return [which, effect, copyPt.ledgerFeesNextOthersStay].join(" ");
}

/**
 * The late fee and the interest typed, offered as the agreement of the installments still to come.
 * It is only for this time until somebody says otherwise.
 */
export function AgreeFees({ form }: { form: ReceiptForm }): ReactElement | null {
  const { agreeable, agree, charge, enrollment, expected, reading } = form;
  if (!agreeable || form.undecided) return null;
  return (
    <div className="grid gap-1">
      <Check checked={agree} onChange={form.setAgree}>
        {formatMessage(
          copyPt.ledgerFeesNextOffer,
          agreedWords(agreeable, baseOf(charge, enrollment)),
        )}
      </Check>
      <p aria-live="polite" className={`${styles.quiet} pl-6`}>
        {agree ? effectWords(form, agreeable) : copyPt.ledgerFeesNextNot}
        {agreeable.interestKept
          ? ` ${formatMessage(
              copyPt.ledgerFeesNextInterestKept,
              plural(expected.days, [copyPt.formatPayDay, copyPt.formatDays]),
              money(reading.interest),
            )}`
          : null}
      </p>
    </div>
  );
}

/** Told in the history together with the money, since both are undone together. */
export function didAgreeWords({ agree, agreeable }: ReceiptForm, did: string): string {
  if (!agree || !agreeable) return did;
  return formatMessage(
    copyPt.ledgerDidAgreeFees,
    did,
    agreedWords(agreeable, null),
    plural(agreeable.rows.length, [copyPt.ledgerFeesNextInOne, copyPt.ledgerFeesNextInMany]),
  );
}

/** What a receipt that never came in does to the agreement made with it; null without one. */
export function undoneWords({ back, kept }: StandingFees): string | null {
  const words = [
    ...(back.length > 0
      ? [plural(back.length, [copyPt.ledgerFeesBackOne, copyPt.ledgerFeesBackMany])]
      : []),
    ...(kept.length > 0
      ? [
          formatMessage(
            kept.length === 1 ? copyPt.ledgerFeesKeptOne : copyPt.ledgerFeesKeptMany,
            days.format(kept.map(({ due }) => date(due))),
          ),
        ]
      : []),
  ];
  return words.join(" ") || null;
}
export function FeesUndone({ fees }: { fees: StandingFees }): ReactElement | null {
  const words = undoneWords(fees);
  return words ? <p className={styles.quiet}>{words}</p> : null;
}
/** The same in the history, only for what really goes back. */
export const didUndoWords = ({ back }: StandingFees, did: string): string =>
  back.length === 0
    ? did
    : formatMessage(
        copyPt.ledgerDidUndoFees,
        did,
        plural(back.length, [copyPt.ledgerFeesNextInOne, copyPt.ledgerFeesNextInMany]),
      );

/** The money did come in, so what was agreed with it goes on, and the screen says where. */
export function FeesStay({ fees: { back, kept } }: { fees: StandingFees }): ReactElement | null {
  const count = back.length + kept.length;
  if (count === 0) return null;
  return (
    <p className={styles.quiet}>
      {plural(count, [copyPt.ledgerFeesStayOne, copyPt.ledgerFeesStayMany])}
    </p>
  );
}
