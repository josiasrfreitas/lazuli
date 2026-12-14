"use client";

import type { ChatOwnUsage, RouterOutputs } from "@lazuli/api";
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

import { chatUsageCopy } from "./copy";
import { costFormatter } from "./cost";
import motion from "./motion.module.css";
import { resetLabel } from "./reset-label";

type Meter = ChatOwnUsage["week"];
type Amounts = RouterOutputs["chat"]["readSettings"]["amounts"]["week"];

const HOVER_DELAY_MS = 150;

const percentFormatter = new Intl.NumberFormat("pt-BR", { style: "percent" });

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
        <span className={figureClass} key={`${amounts.estimatedCostUsd}-${amounts.limitUsd}`}>
          {costFormatter.format(amounts.estimatedCostUsd)} {chatUsageCopy.of}{" "}
          {costFormatter.format(amounts.limitUsd)} {chatUsageCopy.estimated}
        </span>
      ) : null}
    </li>
  );
}

type UsageProps = {
  amounts?: Amounts | undefined;
  usage: ChatOwnUsage;
  now: Date;
  allowance?: { fraction: number; usedCostUsd: number } | undefined;
};

export function ChatUsageDetails({ usage, now, allowance, amounts }: UsageProps): ReactElement {
  return (
    <div className="grid gap-2 text-caption text-muted-foreground">
      <ul className="grid gap-1.5">
        <LimitLine amounts={amounts} meter={usage.week} name={chatUsageCopy.week} now={now} />
      </ul>
      {allowance ? (
        <p>
          <span className="font-semibold text-foreground">{chatUsageCopy.allowance}</span>{" "}
          <Figure value={percentFormatter.format(allowance.fraction)} />{" "}
          {chatUsageCopy.allowanceUsed} · {chatUsageCopy.allowanceWorth}{" "}
          <Figure value={costFormatter.format(allowance.usedCostUsd)} />
        </p>
      ) : null}
      {amounts ? <p>{chatUsageCopy.exempt}</p> : null}
    </div>
  );
}

/**
 * A usage ring in the composer, always visible and without figures at rest. Hover, keyboard
 * focus or a tap opens the details; it reads the caller's own state only and refreshes after
 * each answer by invalidating `chat.myUsage`. The blocked notice in the conversation stays the
 * place that says a limit stopped the questions.
 */
export function ChatUsagePopover({
  usage,
  allowance,
  amounts,
  now = new Date(),
}: Omit<UsageProps, "now"> & { now?: Date }): ReactElement {
  const [open, setOpen] = useState(false);
  const label = ringLabel(usage);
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
          fraction={shownFraction(usage.week)}
          label={label}
          neverBlocks={Boolean(amounts)}
        />
      </PopoverTrigger>
      <PopoverContent align="start" finalFocus={false} initialFocus={false} side="top" size="lg">
        <div className="grid gap-2">
          <div className="grid gap-0.5">
            <PopoverTitle>{chatUsageCopy.heading}</PopoverTitle>
            <PopoverDescription>{chatUsageCopy.description}</PopoverDescription>
          </div>
          <ChatUsageDetails amounts={amounts} allowance={allowance} now={now} usage={usage} />
        </div>
      </PopoverContent>
    </Popover>
  );
}
