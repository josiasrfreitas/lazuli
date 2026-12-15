import { alignQuestion } from "./align-question.js";
import { chatPeriod } from "./period.js";
import { saoPauloDateOnly } from "@lazuli/domain";
import type { rejection } from "../catalog/rejection.js";
import type { StaffUser } from "../trpc/context.js";
import { missingCapability } from "../catalog/run.js";
import {
  type OnAggregate,
  validateFacts,
  executeChatDataset,
  factIndex,
} from "../agent-data/index.js";

import type { JsonValue } from "../catalog/definition.js";
import type { QueryOutputs } from "../catalog/model/query.js";
import type { ChatRun } from "./run.js";
import type { ChatToolCallRecord } from "./store.js";

export type Plan = {
  align?: (input: Record<string, JsonValue>) => Promise<Record<string, JsonValue>>;
  period?: (value: string, named?: boolean) => Promise<JsonValue>;
  access: StaffUser;
  read: Parameters<typeof executeChatDataset>[0]["read"];
  selected: boolean;
  rejected?: { issue: ReturnType<typeof rejection>; retryMessage: string };
  correcting?: boolean;
  calendarRead?: boolean;
};

export function datasetPlan(
  run: Pick<ChatRun, "access" | "startedAt" | "store"> & Partial<Pick<ChatRun, "messages">>,
): Plan {
  const { dataset } = run.store;
  const plan: Plan = {
    access: run.access,
    period: (value, named) =>
      chatPeriod(value, {
        today: saoPauloDateOnly(run.startedAt),
        semester: (selector) =>
          run.store.readTool(async (tx) => {
            plan.calendarRead = true;
            const day = new Date(saoPauloDateOnly(run.startedAt));
            const namedOrPast = selector ? { name: selector } : { endDate: { lt: day } };
            const period =
              selector === "current"
                ? { startDate: { lte: day }, endDate: { gte: day } }
                : namedOrPast;
            const row = await tx.period.findFirst({
              where: {
                deletedAt: null,
                ...period,
              },
              orderBy: { endDate: "desc" },
              select: { name: true, startDate: true, endDate: true },
            });
            if (row && named) return { semester: row.name };
            return row
              ? {
                  from: row.startDate.toISOString().slice(0, "AAAA-MM-DD".length),
                  to: row.endDate.toISOString().slice(0, "AAAA-MM-DD".length),
                }
              : null;
          }),
      }),
    read: dataset
      ? (input, onAggregate) =>
          dataset({ staffUser: run.access, now: run.startedAt, onAggregate }, input)
      : undefined,
    selected: false,
  };
  const question = run.messages?.at(-1);
  if (question?.role === "user" && typeof question.content === "string") {
    const text = question.content;
    plan.align = (input) =>
      alignQuestion(input, {
        question: text,
        today: saoPauloDateOnly(run.startedAt),
        resolve: plan.period!,
      });
  }
  return plan;
}

export function datasetLine(plan?: Plan): string {
  if (!plan) return "";
  const identity = { staffUser: plan.access, client: "chat" } as const;
  return missingCapability(identity, []) ? "" : factIndex(plan.access);
}

export async function consultDataset(
  plan: Plan,
  call: {
    input: JsonValue;
    calls: ChatToolCallRecord[];
    simulate: boolean;
    onAggregate?: OnAggregate;
  },
): Promise<QueryOutputs> {
  plan.selected = true;
  const { input } = call;
  if (
    plan.align &&
    !call.simulate &&
    input &&
    typeof input === "object" &&
    !Array.isArray(input) &&
    validateFacts({ staffUser: plan.access, client: "chat" }, input)
  )
    call = { ...call, input: await plan.align(input) };
  return executeChatDataset(
    {
      ...plan,
      onStructural(issue, retryMessage) {
        if (!plan.correcting && !plan.calendarRead) plan.rejected = { issue, retryMessage };
      },
    },
    call,
  );
}
