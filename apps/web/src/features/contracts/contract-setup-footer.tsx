"use client";
import type { ReactElement } from "react";
import { ArrowLeft, ArrowRight, Check } from "lucide-react";
import { Button } from "@lazuli/ui";
import copyPt from "../../i18n/pt";
import type { ContractOperation } from "./new-contract-state";
import type { SetupStep } from "./contract-setup-model";
import styles from "./contract-setup.module.css";

type FooterProps = {
  offer: Pick<ContractOperation["offer"], "data">;
  pending: boolean;
  completeLabel: string;
  onBack: () => void;
  onSaveWithout?: () => void;
};

function nextButtonLabel(
  next: SetupStep | undefined,
  { completeLabel, wider }: { completeLabel: string; wider: boolean },
): string {
  if (!next) return completeLabel;
  if (next === "review") return wider ? copyPt.continuityCheck : copyPt.checkContract;
  if (next === "material") return copyPt.goToMaterials;
  return copyPt.continue;
}

export function SetupFooter({
  id,
  step,
  steps,
  index,
  props,
  onEdit,
}: {
  id: string;
  step: SetupStep;
  steps: readonly SetupStep[];
  index: number;
  props: FooterProps;
  onEdit: (step: SetupStep) => void;
}): ReactElement {
  const back = (): void => {
    if (index === 0) props.onBack();
    else onEdit(steps[index - 1] ?? "parties");
  };
  return (
    <div className={styles.footer}>
      {props.onSaveWithout && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={props.pending}
          onClick={props.onSaveWithout}
        >
          {copyPt.saveUncontracted}
        </Button>
      )}
      <div className={styles.footerActions}>
        <Button
          type="button"
          size="compact-responsive"
          variant="ghost"
          disabled={props.pending}
          onClick={back}
        >
          <ArrowLeft aria-hidden="true" /> {copyPt.back2}
        </Button>
        <Button
          form={id}
          type="submit"
          size="compact-responsive"
          loading={props.pending}
          disabled={props.pending || !props.offer.data}
        >
          {step === "review" ? <Check aria-hidden="true" /> : <ArrowRight aria-hidden="true" />}
          {nextButtonLabel(steps[index + 1], {
            completeLabel: props.completeLabel,
            wider: steps.includes("class"),
          })}
        </Button>
      </div>
    </div>
  );
}
