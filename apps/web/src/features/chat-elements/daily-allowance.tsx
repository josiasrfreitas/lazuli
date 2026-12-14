"use client";

import { UsageMeter } from "@lazuli/ui/components/usage-meter";
import type { ReactElement } from "react";

import { trpc } from "~/lib/trpc";

import { sheetCopy } from "./sheet-copy";

const COST_DIGITS = 4;
const ALMOST_FULL = 0.999;
const tokenFormatter = new Intl.NumberFormat("pt-BR");
const costFormatter = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "USD",
  minimumFractionDigits: COST_DIGITS,
  maximumFractionDigits: COST_DIGITS,
});

/** Over only from the run that crossed the figure, so reaching it exactly is not yet over. */
function allowanceFraction(group: {
  usedTokens: number;
  dailyTokens: number;
  over: boolean;
}): number {
  if (group.over) return 1;
  return group.dailyTokens === 0 ? 0 : Math.min(group.usedTokens / group.dailyTokens, ALMOST_FULL);
}

/**
 * The school's tokens today against the provider's complimentary daily allowance, per model group,
 * plus the models outside any group. For the developer only; it never blocks anyone.
 */
export function DailyAllowance(): ReactElement {
  const allowance = trpc.chat.dailyAllowance.useQuery();
  if (allowance.isError)
    return <p className="text-caption text-destructive">{sheetCopy.allowanceFailed}</p>;
  if (!allowance.data) return <p className="text-caption text-muted-foreground">…</p>;
  if (!allowance.data.enabled)
    return (
      <p className="text-caption text-muted-foreground">
        Salve para acompanhar a cota gratuita diária.
      </p>
    );
  const { groups, charged, serviceTiers } = allowance.data;
  return (
    <div className="grid gap-4">
      <p className="text-caption text-muted-foreground">{sheetCopy.allowanceDescription}</p>
      {groups.map((group) => (
        <UsageMeter
          detail={
            <span className="tabular-nums">
              {tokenFormatter.format(group.usedTokens)} / {tokenFormatter.format(group.dailyTokens)}{" "}
              tokens
              {group.over
                ? ` · ${costFormatter.format(group.excessCostUsd)} ${sheetCopy.excess}`
                : null}
            </span>
          }
          fraction={allowanceFraction(group)}
          key={group.group}
          label={sheetCopy.allowanceGroups[group.group]}
          resetLabel={sheetCopy.allowanceRenews}
          stateLabels={{ reached: sheetCopy.allowanceOver }}
        />
      ))}
      <p className="text-caption text-muted-foreground">
        <span className="font-semibold text-foreground">{sheetCopy.charged}:</span>{" "}
        <span className="tabular-nums">
          {tokenFormatter.format(charged.usedTokens)} tokens ·{" "}
          {costFormatter.format(charged.estimatedCostUsd)}
        </span>
      </p>
      {serviceTiers.length > 0 ? (
        <p className="text-caption text-muted-foreground">
          <span className="font-semibold text-foreground">{sheetCopy.serviceTiers}:</span>{" "}
          {serviceTiers
            .map((tier) => `${tier.tier} ${tokenFormatter.format(tier.tokens)}`)
            .join(" · ")}
        </p>
      ) : null}
    </div>
  );
}
