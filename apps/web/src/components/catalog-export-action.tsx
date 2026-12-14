import { Button } from "@lazuli/ui/components/button";
import { Check, FileOutput, LoaderCircle, LockKeyhole, RotateCcw, Clock } from "lucide-react";
import type { ReactElement } from "react";
import copy from "../i18n/pt";
import styles from "./catalog-export-action.module.css";

export type CatalogExportState =
  | "idle"
  | "requesting"
  | "generating"
  | "ready"
  | "failed"
  | "refused"
  | "too-many-requests";

function presentation(
  state: CatalogExportState,
): [label: string, icon: typeof FileOutput, message?: string] {
  switch (state) {
    case "idle": {
      return [copy.catalogExportDownload, FileOutput];
    }
    case "requesting": {
      return [copy.requestingEllipsis, LoaderCircle];
    }
    case "generating": {
      return [copy.catalogExportGenerating, LoaderCircle];
    }
    case "ready": {
      return [copy.catalogExportReady, Check];
    }
    case "failed": {
      return [copy.catalogExportRetry, RotateCcw, copy.unableToExportTryAgain];
    }
    case "refused": {
      return [copy.catalogExportRefused, LockKeyhole, copy.catalogExportDenied];
    }
    case "too-many-requests": {
      return [copy.catalogExportRetry, Clock, copy.catalogExportWait];
    }
  }
}

type ActionProps = { title: string; state: CatalogExportState; download: () => void };

export function CatalogExportAction({ title, state, download }: ActionProps): ReactElement {
  const [label, Icon, message] = presentation(state);
  const busy = state === "requesting" || state === "generating";
  const successClass = state === "ready" ? styles.tick : undefined;
  return (
    <span className={styles.action}>
      <Button
        variant="secondary"
        size="sm"
        disabled={busy || state === "refused"}
        focusableWhenDisabled
        aria-busy={busy}
        aria-label={label + " — " + title}
        onClick={download}
      >
        <span className={styles.label} key={state}>
          <Icon aria-hidden="true" className={busy ? styles.spin : successClass} />
          {label}
        </span>
      </Button>
      <span role="status" className={styles.status}>
        {label}
      </span>
      {message && (
        <span key={state} role="alert" className={styles.message}>
          {message}
        </span>
      )}
    </span>
  );
}
