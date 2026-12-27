import type { ReactElement } from "react";
import { Checkbox } from "@lazuli/ui";
import type { Charge, OpenCharge } from "@lazuli/domain/student-ledger";
import { formatBRLFromCents as money } from "~/lib/format";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { chargeLabel } from "./texts";
import styles from "./panel.module.css";

/** The other charges this same money paid. None comes chosen, not even the one that matches. */
export function Elsewhere({
  targets,
  chosen,
  onChange,
  shares,
  surplus,
  left,
}: {
  targets: readonly OpenCharge[];
  chosen: readonly string[];
  onChange: (ids: readonly string[]) => void;
  shares: readonly { charge: Charge; cents: number }[];
  surplus: number;
  left: number;
}): ReactElement {
  return (
    <div aria-label={copyPt.ledgerWhichCharge} className={styles.targets} role="group">
      {targets.map(({ charge, owed }) => {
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
              {chargeLabel(charge)}
              {owed === surplus ? <small>{copyPt.ledgerMatchesSurplus}</small> : null}
              {share && share.cents < owed ? (
                <small>{formatMessage(copyPt.ledgerTakesPart, money(share.cents))}</small>
              ) : null}
            </span>
            <strong>{money(owed)}</strong>
          </label>
        );
      })}
      {chosen.length > 0 && left > 0 ? (
        <p className={styles.quiet}>{formatMessage(copyPt.ledgerSurplusLeft, money(left))}</p>
      ) : null}
    </div>
  );
}
