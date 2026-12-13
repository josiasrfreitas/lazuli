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
import { UsageRing } from "@lazuli/ui/components/usage-ring";
import { useState, type ReactElement } from "react";

import { trpc } from "~/lib/trpc";

import { chatUsageCopy } from "./copy";
import motion from "./motion.module.css";
import { resetLabel } from "./reset-label";

type Meter = ChatOwnUsage["window"];
type Amounts = NonNullable<ChatOwnUsage["amounts"]>["window"];

const COST_DIGITS = 4;
const PERCENT = 100;
const HOVER_DELAY_MS = 150;
const tokenFormatter = new Intl.NumberFormat("pt-BR");
const percentFormatter = new Intl.NumberFormat("pt-BR", { style: "percent" });
const costFormatter = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "USD",
  minimumFractionDigits: COST_DIGITS,
  maximumFractionDigits: COST_DIGITS,
});

function shownFraction(meter: Meter): number {
  return meter.reached ? 1 : meter.fraction;
}

/** "Uso do chat: 4% da semana", the ring's text alternative. The week is the only limit shown. */
export function ringLabel(usage: ChatOwnUsage): string {
  return `${chatUsageCopy.ringLabel}: ${percentFormatter.format(shownFraction(usage.week))} ${chatUsageCopy.ofWeek}`;
}

const figureClass = `whitespace-nowrap tabular-nums ${motion.value}`;
const reachedClass = `font-semibold text-destructive ${motion.value}`;

/** A figure that fades in whenever its value changes: the key makes each value a new element. */
function Figure({ value }: { value: string }): ReactElement {
  return (
    <span className={figureClass} key={value}>
      {value}
    </span>
  );
}

function LimitLine({
  name,
  meter,
  amounts,
  now,
}: {
  name: string;
  meter: Meter;
  amounts: Amounts | undefined;
  now: Date;
}): ReactElement {
  return (
    <li className="grid gap-0.5">
      <span>
        <span className="font-semibold text-foreground">{name}</span> ·{" "}
        <Figure value={percentFormatter.format(shownFraction(meter))} />
        {meter.reached ? (
          <span className={reachedClass}> · {chatUsageCopy.reached}</span>
        ) : null} ·{" "}
        <Figure value={resetLabel(meter.resetsAt, now)} />
      </span>
      {amounts ? (
        <span className={figureClass} key={`${amounts.usedTokens}-${amounts.limitTokens}`}>
          {tokenFormatter.format(amounts.usedTokens)} {chatUsageCopy.tokensOf}{" "}
          {tokenFormatter.format(amounts.limitTokens)} {chatUsageCopy.tokens} ·{" "}
          {costFormatter.format(amounts.estimatedCostUsd)} {chatUsageCopy.estimated}
        </span>
      ) : null}
    </li>
  );
}

/**
 * What the hover discloses: the week's share and when it renews, and the active plan (the 5-hour
 * fields the server may still send are ignored: the week is the only limit). Tokens
 * and dollars appear only when the server sent them, which it does for a SYSTEM_ADMIN only.
 */
export function ChatUsageDetails({
  usage,
  now,
  allowance,
}: {
  usage: ChatOwnUsage;
  now: Date;
  allowance?: { fraction: number; usedCostUsd: number } | undefined;
}): ReactElement {
  return (
    <div className="grid gap-2 text-caption text-muted-foreground">
      <ul className="grid gap-1.5">
        <LimitLine
          amounts={usage.amounts?.week}
          meter={usage.week}
          name={chatUsageCopy.week}
          now={now}
        />
      </ul>
      {allowance ? (
        <p>
          <span className="font-semibold text-foreground">{chatUsageCopy.allowance}</span>{" "}
          <Figure value={percentFormatter.format(allowance.fraction)} />{" "}
          {chatUsageCopy.allowanceUsed} · {chatUsageCopy.allowanceWorth}{" "}
          <Figure value={costFormatter.format(allowance.usedCostUsd)} />
        </p>
      ) : null}
      {usage.exempt ? <p>{chatUsageCopy.exempt}</p> : null}
    </div>
  );
}

/** The larger-model allowance today, for the SYSTEM_ADMIN's hover; never fetched for others. */
function useAllowance(enabled: boolean): { fraction: number; usedCostUsd: number } | undefined {
  const allowance = trpc.chat.dailyAllowance.useQuery(undefined, { enabled });
  const larger = allowance.data?.groups.find((group) => group.group === "larger");
  if (!larger) return undefined;
  const fraction = larger.dailyTokens === 0 ? 1 : larger.usedTokens / larger.dailyTokens;
  return { fraction: Math.round(fraction * PERCENT) / PERCENT, usedCostUsd: larger.usedCostUsd };
}

/**
 * A usage ring in the composer, always visible and without figures at rest. Hover, keyboard
 * focus or a tap opens the details; it reads the caller's own state only and refreshes after
 * each answer by invalidating `chat.myUsage`. The blocked notice in the conversation stays the
 * place that says a limit stopped the questions.
 */
export function ChatUsageButton(): ReactElement | null {
  const usage = trpc.chat.myUsage.useQuery();
  const allowance = useAllowance(usage.data?.exempt === true);
  const [open, setOpen] = useState(false);
  if (!usage.data) return null;
  const label = ringLabel(usage.data);
  return (
    <Popover onOpenChange={setOpen} open={open}>
      <PopoverTrigger
        delay={HOVER_DELAY_MS}
        onBlur={() => setOpen(false)}
        onFocus={() => setOpen(true)}
        openOnHover
        render={<Button aria-label={label} size="icon-sm" type="button" variant="ghost" />}
      >
        <UsageRing
          fraction={shownFraction(usage.data.week)}
          label={label}
          neverBlocks={usage.data.exempt}
        />
      </PopoverTrigger>
      <PopoverContent align="start" finalFocus={false} initialFocus={false} side="top" size="lg">
        <div className="grid gap-2">
          <div className="grid gap-0.5">
            <PopoverTitle>{chatUsageCopy.heading}</PopoverTitle>
            <PopoverDescription>
              {chatUsageCopy.plan} {usage.data.plan.label}
            </PopoverDescription>
          </div>
          <ChatUsageDetails allowance={allowance} now={new Date()} usage={usage.data} />
        </div>
      </PopoverContent>
    </Popover>
  );
}
