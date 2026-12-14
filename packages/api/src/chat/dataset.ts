import type { rejection } from "../catalog/rejection.js";
import type { StaffUser } from "../trpc/context.js";
import { missingCapability } from "../catalog/run.js";
import { type OnAggregate, executeChatDataset, factIndex } from "../agent-data/index.js";

import type { JsonValue } from "../catalog/definition.js";
import type { QueryOutputs } from "../catalog/model/query.js";
import type { ChatRun } from "./run.js";
import type { ChatToolCallRecord } from "./store.js";

export type Plan = {
  access: StaffUser;
  read: Parameters<typeof executeChatDataset>[0]["read"];
  selected: boolean;
  rejected?: ReturnType<typeof rejection>;
  correcting?: boolean;
};

export function datasetPlan(run: Pick<ChatRun, "access" | "startedAt" | "store">): Plan {
  const { dataset } = run.store;
  return {
    access: run.access,
    read: dataset
      ? (input, onAggregate) =>
          dataset({ staffUser: run.access, now: run.startedAt, onAggregate }, input)
      : undefined,
    selected: false,
  };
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
  return executeChatDataset(
    {
      ...plan,
      onStructural(issue) {
        if (!plan.correcting) plan.rejected = issue;
      },
    },
    call,
  );
}
