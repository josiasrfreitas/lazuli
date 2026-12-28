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
  | { kind: "open"; count: number; cents: number; contractIds: string[] };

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
      <strong id="open-tuition-question">{tuitionText(tuition)}</strong>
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
      {choice && <p>{choice === "KEEP" ? copyPt.statusKeepChargingHint : endingHint(tuition)}</p>}
      {missing && (
        <p role="alert" className="text-caption text-destructive">
          {copyPt.statusChooseOpenTuition}
        </p>
      )}
    </div>
  );
}

type OpenTuition = Extract<Tuition, { kind: "open" }>;

function tuitionText({ count, cents, contractIds }: OpenTuition): string {
  if (count === 1) return formatMessage(copyPt.statusFormatOneOpenTuition, money(cents));
  return contractIds.length === 1
    ? formatMessage(copyPt.statusFormatOpenTuition, count, money(cents))
    : formatMessage(
        copyPt.statusFormatOpenTuitionContracts,
        count,
        money(cents),
        contractIds.length,
      );
}

const endingHint = ({ contractIds }: OpenTuition): string =>
  contractIds.length === 1 ? copyPt.statusEndContractHint : copyPt.statusEndContractsHint;

type TuitionDecision = Parameters<typeof OpenTuitionQuestion>[0] & {
  endsContract: boolean;
  /** Runs `keep` when nothing is open or charging goes on; asks or opens the contracts otherwise. */
  answer: (actions: { keep: () => void; end: (contractIds: string[]) => void }) => void;
};

export function useTuitionDecision(studentId: string, leaving: boolean): TuitionDecision {
  const [choice, setChoice] = useState<TuitionChoice | null>(null);
  const [asked, setAsked] = useState(false);
  const tuition = useOpenTuition(studentId, leaving);
  return {
    tuition,
    choice,
    missing: asked && choice === null,
    onChoose: setChoice,
    endsContract: tuition.kind === "open" && choice === "END",
    answer: ({ keep, end }) => {
      if (tuition.kind === "loading") return;
      if (tuition.kind !== "open" || choice === "KEEP") keep();
      else if (choice === "END") end(tuition.contractIds);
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
  if (open.length === 0) return { kind: "none" };
  return {
    kind: "open",
    contractIds: [...new Set(open.map((row) => row.contractId))],
    count: open.reduce((sum, row) => sum + row.count, 0),
    cents: open.reduce((sum, row) => sum + row.cents, 0),
  };
}
