import type { ReactElement } from "react";
import { RefreshCw } from "lucide-react";
import { Alert, Button } from "@lazuli/ui";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";

/** Someone saved this contract after it was opened here: nothing typed is wrong, only old. */
export function ConflictNotice({ onRefresh }: { onRefresh: () => void }): ReactElement {
  return (
    <Alert variant="warning">
      <strong>{copyPt.contractChangedElsewhere}</strong>
      <p>{copyPt.contractChangedElsewhereHint}</p>
      <Button type="button" size="sm" variant="secondary" onClick={onRefresh}>
        <RefreshCw aria-hidden="true" /> {copyPt.updateContract}
      </Button>
    </Alert>
  );
}

/** After the update: what was typed is still there, except for what no longer fits. */
export function RefreshedNotice({ lost }: { lost: readonly number[] }): ReactElement {
  return (
    <Alert role="status" variant={lost.length > 0 ? "warning" : "info"}>
      {copyPt.contractRefreshed}
      {lost.length > 0 && ` ${formatMessage(copyPt.formatContractRefreshLost, lost.join(", "))}`}
    </Alert>
  );
}
