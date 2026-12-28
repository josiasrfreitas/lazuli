import { useState, type ReactElement } from "react";
import { Checkbox } from "@lazuli/ui";
import type { Charge, OpenCharge } from "@lazuli/domain/student-ledger";
import { formatBRLFromCents as money } from "~/lib/format";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { useLedger } from "./store";
import { chargeLabel, plural } from "./texts";
import styles from "./panel.module.css";

const SHORT = 3;
/** The other charges this same money paid. None comes chosen, not even the one that matches. */
export function Elsewhere({
  targets,
  chosen,
  onChange,
  shares,
  surplus,
  left,
  nextReached,
  studentOf,
}: {
  targets: readonly OpenCharge[];
  chosen: readonly string[];
  onChange: (ids: readonly string[]) => void;
  shares: readonly { charge: Charge; cents: number }[];
  surplus: number;
  left: number;
  /** How many of the next tuitions take what is left. */
  nextReached: number;
  /** Named only when it is somebody else's. */
  studentOf: (chargeId: string) => string | null;
}): ReactElement {
  const ledger = useLedger();
  const [all, setAll] = useState(false);
  const shown = targets.filter(
    ({ charge }, index) => all || index < SHORT || chosen.includes(charge.id),
  );
  const hidden = targets.length - shown.length;
  return (
    <div aria-label={copyPt.ledgerWhichCharge} className={styles.targets} role="group">
      {shown.map(({ charge, owed }, index) => {
        const student = studentOf(charge.id);
        const share = shares.find((item) => item.charge.id === charge.id);
        return (
          <label className={styles.target} key={charge.id}>
            <Checkbox
              checked={chosen.includes(charge.id)}
              onCheckedChange={(on) =>
                onChange(on ? [...chosen, charge.id] : chosen.filter((id) => id !== charge.id))
              }
            />
            <span>
              {student
                ? formatMessage(copyPt.ledgerOfStudent, chargeLabel(charge, ledger), student)
                : chargeLabel(charge, ledger)}
              {index === 0 && owed === surplus ? (
                <small>{copyPt.ledgerMatchesSurplus}</small>
              ) : null}
              {!share && left === 0 && chosen.includes(charge.id) ? (
                <small>{copyPt.ledgerTakesNothing}</small>
              ) : null}
              {share && share.cents < owed ? (
                <small>{formatMessage(copyPt.ledgerTakesPart, money(share.cents))}</small>
              ) : null}
            </span>
            <strong>{money(owed)}</strong>
          </label>
        );
      })}
      {hidden > 0 ? (
        <button className={styles.link} onClick={() => setAll(true)} type="button">
          {plural(hidden, [copyPt.ledgerMoreChargeOne, copyPt.ledgerMoreChargeMany])}
        </button>
      ) : null}
      {chosen.length > 0 && left > 0 ? (
        <p className={styles.quiet}>
          {formatMessage(
            nextReached > 0 ? copyPt.ledgerSurplusNext : copyPt.ledgerSurplusLeft,
            money(left),
          )}
        </p>
      ) : null}
    </div>
  );
}
