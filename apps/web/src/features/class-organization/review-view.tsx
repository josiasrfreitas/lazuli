import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import type { ReactElement } from "react";
import { Button } from "@lazuli/ui";
import { CheckCheck, ListChecks } from "lucide-react";
import styles from "./review.module.css";

type FooterProps = {
  selected: number;
  plans: number;
  hidden: number;
  viewBatch: boolean;
  working: boolean;
  onViewBatch: () => void;
  onConfirm: () => void;
};

export function ReviewFooter({
  selected,
  plans,
  hidden,
  viewBatch,
  working,
  onViewBatch,
  onConfirm,
}: FooterProps): ReactElement {
  const who =
    selected === 1 ? copyPt.value1Student : formatMessage(copyPt.formatStudents, selected);
  const where = plans === 1 ? copyPt.value1Class : formatMessage(copyPt.formatClasses, plans);
  const confirmLabel =
    selected === 1 ? copyPt.confirm1Link : formatMessage(copyPt.formatConfirmLinks, selected);
  return (
    <footer
      id="review-batch"
      aria-label={copyPt.lotOfLinks}
      className={styles.footer}
      tabIndex={-1}
    >
      <div className={styles.batchSummary} role="status">
        <strong>
          {who} {copyPt.in} {where}
        </strong>
        {hidden > 0 && !viewBatch && (
          <span>
            {hidden} {copyPt.outsideTheFilter}
          </span>
        )}
      </div>
      <div className={styles.batchActions}>
        {!viewBatch && (
          <Button variant="ghost" size="sm" onClick={onViewBatch} disabled={working}>
            <ListChecks /> {copyPt.seeLot}
          </Button>
        )}
        <Button size="sm" disabled={working || selected === 0} onClick={onConfirm}>
          <CheckCheck /> {working ? copyPt.confirmingProgress : confirmLabel}
        </Button>
      </div>
    </footer>
  );
}
