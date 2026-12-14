import type { ChatOwnUsage } from "@lazuli/api";

import type { ChatModelOption } from "../../src/features/chat-elements/model-select";

export const personModels: ChatModelOption[] = [
  { id: "gpt-6-luna", multiplier: 1 },
  { id: "gpt-6.2-sol", multiplier: 20 },
];

export const personUsage: ChatOwnUsage = {
  blockedBy: null,
  week: { fraction: 0.37, reached: false, resetsAt: "2026-12-21T03:00:00Z" },
  monthResetsAt: null,
};

export const usageTime = new Date("2026-12-16T15:00:00Z");
