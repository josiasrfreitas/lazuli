"use client";

import type { ChatOwnUsage } from "@lazuli/api";
import { Button } from "@lazuli/ui/components/button";
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverTitle,
  PopoverTrigger,
} from "@lazuli/ui/components/popover";
import { UsageMeter, usageMeterState } from "@lazuli/ui/components/usage-meter";
import { Gauge } from "lucide-react";
import type { ReactElement } from "react";

import { trpc } from "~/lib/trpc";

import { chatUsageCopy } from "./copy";
import { resetLabel } from "./reset-label";

type Meter = ChatOwnUsage["window"];
type Amounts = NonNullable<ChatOwnUsage["amounts"]>["window"];

const COST_DIGITS = 4;
const tokenFormatter = new Intl.NumberFormat("pt-BR");
const costFormatter = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "USD",
  minimumFractionDigits: COST_DIGITS,
  maximumFractionDigits: COST_DIGITS,
});
const STATE_LABELS = { near: chatUsageCopy.near, reached: chatUsageCopy.reached };

function shownFraction(meter: Meter): number {
  return meter.reached ? 1 : meter.fraction;
}

/** Tokens and the estimated dollar value, sent by the server to a SYSTEM_ADMIN only. */
function AmountsDetail({ amounts }: { amounts: Amounts }): ReactElement {
  return (
    <>
      <span className="tabular-nums">
        {tokenFormatter.format(amounts.usedTokens)} {chatUsageCopy.tokensOf}{" "}
        {tokenFormatter.format(amounts.limitTokens)} {chatUsageCopy.tokens}
      </span>{" "}
      <span className="tabular-nums">
        · {costFormatter.format(amounts.estimatedCostUsd)} {chatUsageCopy.estimated}
      </span>
    </>
  );
}

/**
 * The person's two limits as meters. A regular person sees a proportion and when it renews; the
 * amounts appear only when the server sent them, which it does for a SYSTEM_ADMIN only.
 */
export function ChatUsageMeters({ usage, now }: { usage: ChatOwnUsage; now: Date }): ReactElement {
  return (
    <div className="grid gap-4">
      <UsageMeter
        detail={usage.amounts ? <AmountsDetail amounts={usage.amounts.window} /> : undefined}
        fraction={shownFraction(usage.window)}
        label={chatUsageCopy.window}
        resetLabel={resetLabel(usage.window.resetsAt, now)}
        stateLabels={STATE_LABELS}
      />
      <UsageMeter
        detail={usage.amounts ? <AmountsDetail amounts={usage.amounts.week} /> : undefined}
        fraction={shownFraction(usage.week)}
        label={chatUsageCopy.week}
        resetLabel={resetLabel(usage.week.resetsAt, now)}
        stateLabels={STATE_LABELS}
      />
      {usage.exempt ? (
        <p className="text-caption text-muted-foreground">{chatUsageCopy.exempt}</p>
      ) : null}
    </div>
  );
}

/** The most pressing of the two meters, which colours the compact trigger. */
function worstState(usage: ChatOwnUsage | undefined): "normal" | "near" | "reached" {
  if (!usage) return "normal";
  return usageMeterState(Math.max(shownFraction(usage.window), shownFraction(usage.week)));
}

function triggerTone(state: "normal" | "near" | "reached"): string {
  if (state === "reached") return "text-destructive";
  return state === "near" ? "text-warning" : "text-muted-foreground";
}

/**
 * A compact gauge beside the composer that opens the meters in a popover. It reads the caller's
 * own state only and is refreshed after each answer by invalidating `chat.myUsage`.
 */
export function ChatUsageButton(): ReactElement {
  const usage = trpc.chat.myUsage.useQuery();
  const state = worstState(usage.data);
  return (
    <Popover>
      <PopoverTrigger
        render={
          <Button aria-label={chatUsageCopy.trigger} size="icon-sm" type="button" variant="ghost" />
        }
      >
        <Gauge aria-hidden="true" className={triggerTone(state)} />
      </PopoverTrigger>
      <PopoverContent align="start" side="top" size="lg">
        <div className="grid gap-3">
          <div className="grid gap-1">
            <PopoverTitle>{chatUsageCopy.heading}</PopoverTitle>
            <PopoverDescription>
              {usage.data ? `${chatUsageCopy.plan} ${usage.data.plan.label} · ` : null}
              {chatUsageCopy.description}
            </PopoverDescription>
          </div>
          {usage.isError ? (
            <p className="text-caption text-destructive">{chatUsageCopy.failed}</p>
          ) : null}
          {usage.data ? <ChatUsageMeters now={new Date()} usage={usage.data} /> : null}
        </div>
      </PopoverContent>
    </Popover>
  );
}
