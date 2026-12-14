import { Button } from "@lazuli/ui/components/button";
import { Check, FileOutput, LoaderCircle, LockKeyhole, RotateCcw, Clock } from "lucide-react";
import { useEffect, type ReactElement } from "react";
import { toastManager } from "@lazuli/ui/components/toast";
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
      return [copy.tryAgain, RotateCcw, copy.unableToExportTryAgain];
    }
    case "refused": {
      return [copy.catalogExportRefused, LockKeyhole, copy.catalogExportDenied];
    }
    case "too-many-requests": {
      return [copy.tryAgain, Clock, copy.catalogExportWait];
    }
  }
}

type ActionProps = {
  header?: boolean | undefined;
  idleLabel?: string | undefined;
  title: string;
  state: CatalogExportState;
  download: () => void;
  /** The panel still shows other data than the request would export (a period change, a failed refresh). */
  stale?: boolean | undefined;
};

export function CatalogExportAction({
  title,
  state,
  download,
  header,
  idleLabel,
  stale,
}: ActionProps): ReactElement {
  const [defaultLabel, Icon, message] = presentation(state);
  const label = state === "idle" && idleLabel ? idleLabel : defaultLabel;
  const name = label + " — " + title;
  useEffect(() => {
    if (header && message) toastManager.add({ title: message, description: title, type: "error" });
  }, [header, message, title]);
  const busy = state === "requesting" || state === "generating";
  const successClass = state === "ready" ? styles.tick : undefined;
  return (
    <span className={styles.action} data-header={header}>
      <Button
        variant="secondary"
        size="sm"
        disabled={busy || state === "refused" || stale === true}
        focusableWhenDisabled
        aria-busy={busy}
        aria-label={name}
        title={name}
        onClick={download}
      >
        <span className={styles.label} key={state}>
          <Icon aria-hidden="true" className={busy ? styles.spin : successClass} />
          <span className={styles.text}>{label}</span>
        </span>
      </Button>
      <span role="status" className={styles.status}>
        {label}
      </span>
      {!header && message && (
        <span key={state} role="alert" className={styles.message}>
          {message}
        </span>
      )}
    </span>
  );
}
