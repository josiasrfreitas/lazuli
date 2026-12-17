"use client";

import type { ChatOwnUsage, ChatProvider, RouterOutputs } from "@lazuli/api";
import { Button } from "@lazuli/ui/components/button";
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverTitle,
  PopoverTrigger,
} from "@lazuli/ui/components/popover";
import {
  UsageRing,
  UsageRingMark,
  UsageRingPair,
  usageRingState,
  type UsageRingTone,
} from "@lazuli/ui/components/usage-ring";
import Link from "next/link";
import { useRef, useState, type ReactElement, type ReactNode } from "react";

import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import { chatUsageCopy } from "./copy";
import { costFormatter } from "./cost";
import motion from "./motion.module.css";
import { byProvider, providerNames } from "./provider";
import { ProviderIcon } from "./provider-icon";
import { resetLabel } from "./reset-label";

type Meter = ChatOwnUsage["week"];
type Amount = RouterOutputs["chat"]["readSettings"]["amounts"]["week"];
/** The week in dollars at each provider, for the SYSTEM_ADMIN only. */
type Amounts = Record<ChatProvider, Amount>;

const HOVER_DELAY_MS = 150;

const percentFormatter = new Intl.NumberFormat("pt-BR", { style: "percent" });

const tones = { openai: "primary", anthropic: "alternate" } as const satisfies Record<
  ChatProvider,
  UsageRingTone
>;

function shownFraction(meter: Meter): number {
  return meter.reached ? 1 : meter.fraction;
}

function weekLabel(meter: Meter): string {
  return percentFormatter.format(shownFraction(meter));
}

/** The two providers to tell apart, or null when one week says it all. */
function splitWeeks(usage: ChatOwnUsage): Record<ChatProvider, Meter> | null {
  const week = (provider: ChatProvider): Meter | undefined =>
    usage.providers.find((entry) => entry.provider === provider)?.week;
  const openai = week("openai");
  const anthropic = week("anthropic");
  return openai && anthropic ? { openai, anthropic } : null;
}

/** "Uso do chat: 4% da semana", or both providers' weeks: the button's text alternative. */
export function ringLabel(usage: ChatOwnUsage): string {
  const weeks = splitWeeks(usage);
  return weeks
    ? formatMessage(chatUsageCopy.rings, weekLabel(weeks.openai), weekLabel(weeks.anthropic))
    : formatMessage(chatUsageCopy.ring, weekLabel(usage.week));
}

const figureClass = `whitespace-nowrap tabular-nums ${motion.value}`;
const reachedClass = `font-semibold text-destructive ${motion.value}`;
const nearClass = `font-semibold text-warning ${motion.value}`;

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
  mark,
  children,
}: {
  name: string;
  meter: Meter;
  amounts: Amount | undefined;
  now: Date;
  mark?: ReactNode;
  children?: ReactNode;
}): ReactElement {
  return (
    <li className={mark ? "grid gap-0.5 pl-4" : "grid gap-0.5"}>
      <span className={mark ? "-indent-4" : undefined}>
        {mark}
        <span className="font-semibold text-foreground">{name}</span> ·{" "}
        <Figure value={weekLabel(meter)} />
        {meter.reached ? <span className={reachedClass}> · {chatUsageCopy.reached}</span> : null}
        {usageRingState(shownFraction(meter)) === "near" ? (
          <span className={nearClass}> · {chatUsageCopy.near}</span>
        ) : null}{" "}
        · <Figure value={resetLabel(meter.resetsAt, now)} />
      </span>
      {amounts ? (
        <span className={figureClass} key={`${amounts.estimatedCostUsd}-${amounts.limitUsd}`}>
          {costFormatter.format(amounts.estimatedCostUsd)} {chatUsageCopy.of}{" "}
          {costFormatter.format(amounts.limitUsd)} {chatUsageCopy.estimated}
        </span>
      ) : null}
      {children}
    </li>
  );
}

type Allowance = { fraction: number; usedCostUsd: number };

type UsageProps = {
  amounts?: Amounts | undefined;
  usage: ChatOwnUsage;
  now: Date;
  /** OpenAI's complimentary daily tokens. */
  allowance?: Allowance | undefined;
};

function AllowanceLine({
  allowance,
  nested = false,
}: {
  allowance: Allowance;
  /** Under a provider's name, which keeps the only emphasis. */
  nested?: boolean;
}): ReactElement {
  return (
    <p>
      <span className={nested ? undefined : "font-semibold text-foreground"}>
        {chatUsageCopy.allowance}
      </span>{" "}
      <Figure value={percentFormatter.format(allowance.fraction)} /> {chatUsageCopy.allowanceUsed} ·{" "}
      {chatUsageCopy.allowanceWorth} <Figure value={costFormatter.format(allowance.usedCostUsd)} />
    </p>
  );
}

/** One provider: the week alone, as before there were two. */
function SingleWeek({ usage, now, allowance, amounts }: UsageProps): ReactElement {
  const provider = usage.providers[0]?.provider ?? "openai";
  return (
    <>
      <ul className="grid gap-1.5">
        <LimitLine
          amounts={amounts && byProvider(amounts, provider)}
          meter={usage.week}
          name={chatUsageCopy.week}
          now={now}
        />
      </ul>
      {allowance && provider === "openai" ? <AllowanceLine allowance={allowance} /> : null}
    </>
  );
}

export function ChatUsageDetails(props: UsageProps): ReactElement {
  const { usage, now, allowance, amounts } = props;
  const split = splitWeeks(usage) !== null;
  return (
    <div className="grid gap-2 text-caption text-muted-foreground">
      {split ? (
        <ul className="grid gap-2">
          {usage.providers.map(({ provider, week }) => (
            <LimitLine
              amounts={amounts && byProvider(amounts, provider)}
              key={provider}
              mark={
                <span className="mr-1.5 inline-flex items-center gap-2 align-middle">
                  <UsageRingMark
                    fraction={shownFraction(week)}
                    neverBlocks={Boolean(amounts)}
                    tone={byProvider(tones, provider)}
                  />
                  <ProviderIcon provider={provider} />
                </span>
              }
              meter={week}
              name={byProvider(providerNames, provider)}
              now={now}
            >
              {allowance && provider === "openai" ? (
                <AllowanceLine allowance={allowance} nested />
              ) : null}
            </LimitLine>
          ))}
        </ul>
      ) : (
        <SingleWeek {...props} />
      )}
      {amounts ? <p>{chatUsageCopy.exempt}</p> : null}
    </div>
  );
}

/** OpenAI outside and Anthropic inside, or the one ring. */
function Rings({ usage, exempt }: { usage: ChatOwnUsage; exempt: boolean }): ReactElement {
  const weeks = splitWeeks(usage);
  const label = ringLabel(usage);
  return weeks ? (
    <UsageRingPair
      inner={shownFraction(weeks.anthropic)}
      label={label}
      neverBlocks={exempt}
      outer={shownFraction(weeks.openai)}
    />
  ) : (
    <UsageRing fraction={shownFraction(usage.week)} label={label} neverBlocks={exempt} />
  );
}

/**
 * The usage rings in the composer, always visible and without figures at rest: one per provider
 * with an offered model. Hover, keyboard focus or a tap opens the details; it reads the caller's
 * own state only and refreshes after each answer by invalidating `chat.myUsage`. The blocked
 * notice in the conversation stays the place that says a limit stopped the questions.
 */
export function ChatUsagePopover({
  usage,
  allowance,
  amounts,
  now = new Date(),
}: Omit<UsageProps, "now"> & { now?: Date }): ReactElement {
  const [open, setOpen] = useState(false);
  const content = useRef<HTMLDivElement>(null);
  return (
    <Popover onOpenChange={setOpen} open={open}>
      <PopoverTrigger
        delay={HOVER_DELAY_MS}
        onBlur={(event) => {
          // Moving into the popover, to its link, keeps it open; Tab gets there through a focus guard.
          const next = event.relatedTarget;
          const entering =
            content.current?.contains(next) || next?.matches("[data-base-ui-focus-guard]");
          if (!entering) setOpen(false);
        }}
        onFocus={(event) => {
          // Keyboard only: a tap also focuses, and its click would close what the focus opened.
          if (event.currentTarget.matches(":focus-visible")) setOpen(true);
        }}
        openOnHover
        render={
          <Button aria-label={ringLabel(usage)} size="icon-sm" type="button" variant="ghost" />
        }
      >
        <Rings exempt={Boolean(amounts)} usage={usage} />
      </PopoverTrigger>
      <PopoverContent align="start" finalFocus={false} initialFocus={false} side="top" size="lg">
        <div className="grid gap-2" ref={content}>
          <div className="grid gap-0.5">
            <PopoverTitle>{chatUsageCopy.heading}</PopoverTitle>
            <PopoverDescription>{chatUsageCopy.description}</PopoverDescription>
          </div>
          <ChatUsageDetails amounts={amounts} allowance={allowance} now={now} usage={usage} />
          {amounts ? (
            <Link
              className="w-fit rounded-sm text-caption text-interactive hover:underline focus-visible:shadow-focus focus-visible:outline-none"
              href="/ajustes?secao=lapis&parte=consumo"
            >
              {copyPt.lapisSeeUsage}
            </Link>
          ) : null}
        </div>
      </PopoverContent>
    </Popover>
  );
}
