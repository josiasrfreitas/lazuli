import type { StaffUser } from "../trpc/context.js";
import { missingCapability } from "../catalog/run.js";
import { executeChatDataset, factIndex } from "../agent-data/index.js";

import type { JsonValue } from "../catalog/definition.js";
import type { QueryOutputs } from "../catalog/model/query.js";
import type { ChatStore, ChatToolCallRecord } from "./store.js";

export type Plan = { access: StaffUser; read: ChatStore["dataset"]; selected: boolean };

export function datasetLine(plan?: Plan): string {
  if (!plan) return "";
  const identity = { staffUser: plan.access, client: "chat" } as const;
  return missingCapability(identity, []) ? "" : factIndex(plan.access);
}

export async function consultDataset(
  plan: Plan,
  call: { input: JsonValue; calls: ChatToolCallRecord[]; simulate: boolean },
): Promise<QueryOutputs> {
  plan.selected = true;
  return executeChatDataset(plan, call);
}
