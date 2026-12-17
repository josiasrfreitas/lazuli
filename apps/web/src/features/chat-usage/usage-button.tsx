"use client";

import type { ReactElement } from "react";

import { trpc } from "~/lib/trpc";

import { ChatUsagePopover } from "./usage-meters";

const PERCENT = 100;

/** The larger-model allowance today, for the SYSTEM_ADMIN's hover; never fetched for others. */
function useAllowance(enabled: boolean): { fraction: number; usedCostUsd: number } | undefined {
  const allowance = trpc.chat.dailyAllowance.useQuery(undefined, { enabled });
  if (!enabled || !allowance.data?.enabled) return undefined;
  const larger = allowance.data.groups.find((group) => group.group === "larger");
  if (!larger) return undefined;
  const fraction = larger.dailyTokens === 0 ? 1 : larger.usedTokens / larger.dailyTokens;
  return { fraction: Math.round(fraction * PERCENT) / PERCENT, usedCostUsd: larger.usedCostUsd };
}

export function ChatUsageButton(): ReactElement | null {
  const usage = trpc.chat.myUsage.useQuery();
  const enabled = trpc.chat.status.useQuery().data?.systemAdmin === true;
  const settings = trpc.chat.readSettings.useQuery(undefined, { enabled });
  const allowance = useAllowance(enabled && settings.data?.shareTraffic === true);
  if (!usage.data) return null;
  return (
    <ChatUsagePopover
      amounts={
        enabled && settings.data
          ? { openai: settings.data.amounts.week, anthropic: settings.data.anthropicWeek }
          : undefined
      }
      usage={usage.data}
      allowance={allowance}
    />
  );
}
