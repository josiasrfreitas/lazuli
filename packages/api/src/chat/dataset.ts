import { evidenceFor, type Reading } from "./evidence.js";
import { z } from "zod";
import { chatPeriod, closedMonths } from "./period.js";
import { saoPauloDateOnly } from "@lazuli/domain";
import type { rejection } from "../catalog/rejection.js";
import type { StaffUser } from "../trpc/context.js";
import { missingCapability } from "../catalog/run.js";
import {
  validateFacts,
  type SchoolDates,
  type OnAggregate,
  executeChatDataset,
  factIndex,
} from "../agent-data/index.js";

import type { JsonValue } from "../catalog/definition.js";
import type { QueryOutputs } from "../catalog/model/query.js";
import type { ChatRun } from "./run.js";
import type { ChatToolCallRecord } from "./store.js";

export type Plan = {
  masked?: import("./masked-turn.js").MaskedTurn;
  seen?: Set<string>;
  terminal?: string;
  dates?: SchoolDates;
  today?: string;
  period?: (value: string, named?: boolean) => Promise<JsonValue>;
  access: StaffUser;
  read: Parameters<typeof executeChatDataset>[0]["read"];
  selected: boolean;
  readings?: Reading[];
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
    today: saoPauloDateOnly(run.startedAt),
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
    readings: [],
  };
  return plan;
}

export function datasetLine(plan?: Plan): string {
  if (!plan) return "";
  const identity = { staffUser: plan.access, client: "chat" } as const;
  return missingCapability(identity, []) ? "" : factIndex(plan.access);
}

const semesterPeriod = z.strictObject({
  semester: z.string().regex(/^(?:atual|último|\d{4}\.[12])$/u),
  closedMonths: z.boolean().optional(),
});

type ResolvedPeriod = Pick<Parameters<typeof executeChatDataset>[1], "input" | "periodIssue">;

function resolveClosedMonths(
  input: Record<string, JsonValue> & { period: JsonValue },
  today?: string,
): ResolvedPeriod {
  const period = today ? closedMonths(input.period, today) : null;
  return {
    input: { ...input, period },
    ...(period === null ? { periodIssue: "no_closed_months" } : {}),
  };
}

async function resolvePeriod(plan: Plan, input: JsonValue): Promise<ResolvedPeriod> {
  if (!plan.period || !input || typeof input !== "object" || Array.isArray(input)) return { input };
  const parsed = semesterPeriod.safeParse(input.period);
  if (!parsed.success) return { input };
  const { semester } = parsed.data;
  const selectors: Record<string, string> = { atual: "semestre atual", último: "último semestre" };
  const range = await plan.period(selectors[semester] ?? semester);
  if (range === null)
    return { input: { ...input, period: null }, periodIssue: "semester_not_found" };
  if (!parsed.data.closedMonths) return { input: { ...input, period: range } };
  return resolveClosedMonths({ ...input, period: range }, plan.today);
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
  const resolved = call.simulate ? { input: call.input } : await resolvePeriod(plan, call.input);
  const output = await executeChatDataset(
    {
      ...plan,
      onStructural(issue, retryMessage) {
        if (!plan.correcting && !plan.calendarRead) plan.rejected = { issue, retryMessage };
      },
    },
    { ...call, ...resolved },
  );

  const result = output.forInterface;
  const request = validateFacts({ staffUser: plan.access, client: "chat" }, resolved.input);

  if (
    result.status === "ok" &&
    request &&
    plan.readings &&
    !request.filters.some((filter) => filter.column === "pagador")
  ) {
    if (!result.analysis?.dimensions.length) request.groupBy = [];
    // A free-text group filter must never be echoed back to a provider.
    for (const filter of request.filters)
      if (filter.column === "grupo") filter.value = "Grupo selecionado";
    const evidence = evidenceFor(request, { result, today: plan.today ?? "" });
    plan.readings.push({ result, evidence });
  }
  return output;
}
