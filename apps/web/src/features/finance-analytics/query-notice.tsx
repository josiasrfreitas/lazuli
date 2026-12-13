import copyPt from "../../i18n/pt";
import { Button } from "@lazuli/ui";
import type { ReactElement } from "react";

export function QueryNotice({
  failed,
  retry,
}: {
  failed: boolean;
  retry: () => void;
}): ReactElement {
  return failed ? (
    <div role="alert">
      {copyPt.couldNotLoadData}{" "}
      <Button variant="ghost" onClick={retry}>
        {copyPt.tryAgain2}
      </Button>
    </div>
  ) : (
    <p role="status">{copyPt.loadingIndicatorsProgress}</p>
  );
}
