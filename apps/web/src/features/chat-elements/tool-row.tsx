"use client";

import type { ChatUIMessage } from "@lazuli/api";
import {
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from "@lazuli/ui/components/trace";
import { CircleAlert, LoaderCircle, Lock } from "lucide-react";
import type { ReactElement } from "react";

import { labCopy } from "~/features/chat-lab/copy";
import { EnrollmentsToolPart } from "~/features/chat-lab/enrollments-part";
import { monthLabel } from "~/features/finance-analytics/chart-shared";

import { elementsCopy } from "./copy";
import { PermissionRefusal } from "./permission-refusal";
import { RevenueChart } from "./revenue-chart";

type Part = ChatUIMessage["parts"][number];
type EnrollmentsPart = Extract<Part, { type: "tool-enrollmentsByMonth" }>;
type RevenuePart = Extract<Part, { type: "tool-revenueByMonth" }>;

const YEAR_START = 2;
const YEAR_END = 4;

function monthTick(month: string): string {
  return `${monthLabel(month)}/${month.slice(YEAR_START, YEAR_END)}`;
}

function period(input: { startMonth: string; endMonth: string }): string {
  return `${monthTick(input.startMonth)} ${elementsCopy.periodSeparator} ${monthTick(input.endMonth)}`;
}

/**
 * The enrollments tool call as one trace line per state: running while the answer streams, an
 * expandable error, and the finished call followed by the lab's chart.
 */
export function EnrollmentsToolRow({
  part,
  streaming,
}: {
  part: EnrollmentsPart;
  streaming: boolean;
}): ReactElement | null {
  if (part.state === "output-available")
    return (
      <>
        <EnrollmentsToolPart part={part} />
        <QueryCaption period={period(part.input)} query="enrollmentsByMonth" />
      </>
    );
  if (part.state === "output-error")
    return <ErrorLine detail={part.errorText} title={labCopy.toolErrorTitle} />;
  if (part.state !== "input-streaming" && part.state !== "input-available") return null;
  return (
    <WaitingLine
      interrupted={elementsCopy.toolInterrupted}
      running={elementsCopy.toolRunning}
      streaming={streaming}
    />
  );
}

/**
 * The revenue tool call. Its result is either the data or a typed refusal: the refusal is drawn
 * here as a fixed card, never from wording written by the model.
 */
export function RevenueToolRow({
  part,
  streaming,
}: {
  part: RevenuePart;
  streaming: boolean;
}): ReactElement | null {
  if (part.state === "output-available") {
    if (part.output.status === "ok")
      return (
        <>
          <RevenueChart result={part.output} />
          <QueryCaption period={period(part.input)} query="revenueByMonth" />
        </>
      );
    return (
      <>
        <Trace>
          <TraceLine>
            <TraceIcon>
              <Lock />
            </TraceIcon>
            <TraceTitle>{elementsCopy.revenueRefused}</TraceTitle>
          </TraceLine>
        </Trace>
        <PermissionRefusal dataClass={part.output.dataClass} />
      </>
    );
  }
  if (part.state === "output-error")
    return <ErrorLine detail={part.errorText} title={elementsCopy.revenueErrorTitle} />;
  if (part.state !== "input-streaming" && part.state !== "input-available") return null;
  return (
    <WaitingLine
      interrupted={elementsCopy.revenueInterrupted}
      running={elementsCopy.revenueRunning}
      streaming={streaming}
    />
  );
}

/** Under a chart: the query that produced it and the period it covers. */
function QueryCaption({ period: covered, query }: { period: string; query: string }): ReactElement {
  return (
    <p className="text-caption text-muted-foreground">
      {elementsCopy.queryCaption} <code className="font-mono">{query}</code> ·{" "}
      {elementsCopy.periodCaption} {covered}
    </p>
  );
}

function ErrorLine({ detail, title }: { detail: string; title: string }): ReactElement {
  return (
    <Trace>
      <TraceCollapsible defaultOpen>
        <TraceCollapsibleTrigger>
          <TraceLine status="error">
            <TraceIcon>
              <CircleAlert />
            </TraceIcon>
            <TraceTitle>{title}</TraceTitle>
          </TraceLine>
        </TraceCollapsibleTrigger>
        <TraceCollapsibleContent>{detail}</TraceCollapsibleContent>
      </TraceCollapsible>
    </Trace>
  );
}

/** A call still waiting for its result after the answer ended was stopped, not left running. */
function WaitingLine({
  interrupted,
  running,
  streaming,
}: {
  interrupted: string;
  running: string;
  streaming: boolean;
}): ReactElement {
  return (
    <Trace>
      <TraceLine role="status" status={streaming ? "running" : "error"}>
        <TraceIcon>
          {streaming ? (
            <LoaderCircle className="animate-spin motion-reduce:animate-none" />
          ) : (
            <CircleAlert />
          )}
        </TraceIcon>
        <TraceTitle>{streaming ? running : interrupted}</TraceTitle>
      </TraceLine>
    </Trace>
  );
}
