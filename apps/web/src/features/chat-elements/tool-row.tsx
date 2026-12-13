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
import { CircleAlert, CircleCheck, LoaderCircle } from "lucide-react";
import type { ReactElement } from "react";

import { labCopy } from "~/features/chat-lab/copy";
import { EnrollmentsToolPart } from "~/features/chat-lab/enrollments-part";
import { monthLabel } from "~/features/finance-analytics/chart-shared";

import { elementsCopy } from "./copy";

type EnrollmentsPart = Extract<ChatUIMessage["parts"][number], { type: "tool-enrollmentsByMonth" }>;

const YEAR_START = 2;
const YEAR_END = 4;

function monthTick(month: string): string {
  return `${monthLabel(month)}/${month.slice(YEAR_START, YEAR_END)}`;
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
        <Trace>
          <TraceLine>
            <TraceIcon>
              <CircleCheck />
            </TraceIcon>
            <TraceTitle>
              {elementsCopy.toolDone} · {monthTick(part.input.startMonth)}{" "}
              {elementsCopy.periodSeparator} {monthTick(part.input.endMonth)}
            </TraceTitle>
          </TraceLine>
        </Trace>
        <EnrollmentsToolPart part={part} />
      </>
    );
  if (part.state === "output-error")
    return (
      <Trace>
        <TraceCollapsible defaultOpen>
          <TraceCollapsibleTrigger>
            <TraceLine status="error">
              <TraceIcon>
                <CircleAlert />
              </TraceIcon>
              <TraceTitle>{labCopy.toolErrorTitle}</TraceTitle>
            </TraceLine>
          </TraceCollapsibleTrigger>
          <TraceCollapsibleContent>{part.errorText}</TraceCollapsibleContent>
        </TraceCollapsible>
      </Trace>
    );
  if (part.state !== "input-streaming" && part.state !== "input-available") return null;
  // A call still waiting for its result after the answer ended was stopped, not left running.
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
        <TraceTitle>
          {streaming ? elementsCopy.toolRunning : elementsCopy.toolInterrupted}
        </TraceTitle>
      </TraceLine>
    </Trace>
  );
}
