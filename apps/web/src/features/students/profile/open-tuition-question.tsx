"use client";
import { useState, type ReactElement } from "react";
import type { RouterOutputs } from "@lazuli/api";
import { SegmentedControl, SegmentedControlItem } from "@lazuli/ui";
import { formatBRLFromCents as money } from "~/lib/format";
import { useStaffAccess } from "~/lib/staff-access-context";
import { trpc } from "~/lib/trpc";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";

export type TuitionChoice = "END" | "KEEP";
export type Tuition =
  | { kind: "none" | "loading" | "failed" | "hidden" }
  | { kind: "open"; count: number; cents: number; contractId: string };

/** Leaving or pausing does not touch the contract, so what is still charged is asked about. */
export function OpenTuitionQuestion({
  tuition,
  choice,
  missing,
  onChoose,
}: {
  tuition: Tuition;
  choice: TuitionChoice | null;
  missing: boolean;
  onChoose: (choice: TuitionChoice) => void;
}): ReactElement | null {
  if (tuition.kind === "none") return null;
  if (tuition.kind === "loading") return <p role="status">{copyPt.statusOpenTuitionLoading}</p>;
  if (tuition.kind !== "open")
    return (
      <p>
        {tuition.kind === "failed" && `${copyPt.statusOpenTuitionFailed} `}
        {copyPt.statusTuitionUnchanged}
      </p>
    );
  return (
    <div className="grid justify-items-start gap-2">
      <strong id="open-tuition-question">
        {tuition.count === 1
          ? formatMessage(copyPt.statusFormatOneOpenTuition, money(tuition.cents))
          : formatMessage(copyPt.statusFormatOpenTuition, tuition.count, money(tuition.cents))}
      </strong>
      <SegmentedControl
        size="sm"
        aria-labelledby="open-tuition-question"
        value={choice}
        onValueChange={(next) => {
          if (next === "END" || next === "KEEP") onChoose(next);
        }}
      >
        <SegmentedControlItem value="END">{copyPt.statusEndContract}</SegmentedControlItem>
        <SegmentedControlItem value="KEEP">{copyPt.statusKeepCharging}</SegmentedControlItem>
      </SegmentedControl>
      {choice && (
        <p>{choice === "END" ? copyPt.statusEndContractHint : copyPt.statusKeepChargingHint}</p>
      )}
      {missing && (
        <p role="alert" className="text-caption text-destructive">
          {copyPt.statusChooseOpenTuition}
        </p>
      )}
    </div>
  );
}

type TuitionDecision = Parameters<typeof OpenTuitionQuestion>[0] & {
  endsContract: boolean;
  /** The contract being ended instead of changing the status directly. */
  ending: string | null;
  setEnding: (contractId: string | null) => void;
  /** Runs `keep` when nothing is open or charging goes on; asks or opens the contract otherwise. */
  answer: (keep: () => void) => void;
};

export function useTuitionDecision(studentId: string, leaving: boolean): TuitionDecision {
  const [choice, setChoice] = useState<TuitionChoice | null>(null);
  const [asked, setAsked] = useState(false);
  const [ending, setEnding] = useState<string | null>(null);
  const tuition = useOpenTuition(studentId, leaving);
  return {
    tuition,
    choice,
    missing: asked && choice === null,
    onChoose: setChoice,
    endsContract: tuition.kind === "open" && choice === "END",
    ending,
    setEnding,
    answer: (keep) => {
      if (tuition.kind === "loading") return;
      if (tuition.kind !== "open" || choice === "KEEP") keep();
      else if (choice === "END") setEnding(tuition.contractId);
      else setAsked(true);
    },
  };
}

function useOpenTuition(studentId: string, leaving: boolean): Tuition {
  const allowed = useStaffAccess().can("contracts-receivables");
  const summary = trpc.finance.studentSummary.useQuery(
    { studentId },
    { enabled: leaving && allowed, staleTime: 0 },
  );
  if (!leaving) return { kind: "none" };
  if (!allowed) return { kind: "hidden" };
  if (summary.isError) return { kind: "failed" };
  if (!summary.data || summary.isFetching) return { kind: "loading" };
  return openTuition(summary.data.contracts);
}

export function openTuition(
  contracts: RouterOutputs["finance"]["studentSummary"]["contracts"],
): Tuition {
  const open = contracts.flatMap((contract) =>
    contract.schedules
      .filter((row) => row.kind === "TUITION" && row.collection.balanceCents > 0)
      .map(({ collection }) => ({
        contractId: contract.id,
        count: collection.count - collection.paidCount - collection.waivedCount,
        cents: collection.balanceCents,
      })),
  );
  const [first] = open;
  if (!first) return { kind: "none" };
  return {
    kind: "open",
    contractId: first.contractId,
    count: open.reduce((sum, row) => sum + row.count, 0),
    cents: open.reduce((sum, row) => sum + row.cents, 0),
  };
}
