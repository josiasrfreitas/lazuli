import type { ReactElement } from "react";
import { Button, ToastAlert } from "@lazuli/ui";
import copyPt from "../../i18n/pt";
import type { ContractOperation } from "./new-contract-state";
import styles from "./contract-setup.module.css";

export function OfferFeedback({
  offer,
}: {
  offer: ContractOperation["offer"];
}): ReactElement | null {
  if (offer.isPending)
    return (
      <p role="status" className={styles.help}>
        {copyPt.loadingConditions}
      </p>
    );
  if (offer.isError)
    return (
      <ToastAlert variant="destructive">
        {copyPt.couldNotLoadConditions}{" "}
        <Button type="button" variant="link" onClick={() => void offer.refetch()}>
          {copyPt.tryAgain2}
        </Button>
      </ToastAlert>
    );
  if (!offer.data)
    return (
      <ToastAlert variant="warning" toastTimeout={0}>
        {copyPt.setFinancialConditionsInSettingsToCreateTheContract}
      </ToastAlert>
    );
  return null;
}
