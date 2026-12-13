import copyPt from "../../i18n/pt";
import type { ReactElement } from "react";
import { Alert } from "@lazuli/ui";
export function DocumentReviewNotice(): ReactElement {
  return (
    <Alert variant="info">
      <strong>{copyPt.checkBeforeSaving}</strong>
      <p>{copyPt.automaticReadingMayContainErrorsReviewAttachmentsOriginalDocuments}</p>
    </Alert>
  );
}
