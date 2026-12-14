"use client";

import type { ReactElement } from "react";

import { trpc } from "~/lib/trpc";

import { ChatUsagePopover } from "./usage-meters";

const PERCENT = 100;

/** The larger-model allowance today, for the SYSTEM_ADMIN's hover; never fetched for others. */
function useAllowance(enabled: boolean): { fraction: number; usedCostUsd: number } | undefined {
  const allowance = trpc.chat.dailyAllowance.useQuery(undefined, { enabled });
  const larger = allowance.data?.groups.find((group) => group.group === "larger");
  if (!larger) return undefined;
  const fraction = larger.dailyTokens === 0 ? 1 : larger.usedTokens / larger.dailyTokens;
  return { fraction: Math.round(fraction * PERCENT) / PERCENT, usedCostUsd: larger.usedCostUsd };
}

export function ChatUsageButton(): ReactElement | null {
  const usage = trpc.chat.myUsage.useQuery();
  const allowance = useAllowance(usage.data?.exempt === true);
  if (!usage.data) return null;
  return <ChatUsagePopover usage={usage.data} allowance={allowance} />;
}
