"use client";

import { Button } from "@lazuli/ui/components/button";
import {
  Sheet,
  SheetBackdrop,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetPortal,
  SheetTitle,
  SheetTrigger,
} from "@lazuli/ui/components/sheet";
import { ChartColumn } from "lucide-react";
import type { ReactElement } from "react";

import { labCopy } from "~/features/chat-lab/copy";
import { ChatUsageTable } from "~/features/chat-lab/usage-table";
import { trpc } from "~/lib/trpc";

import { elementsCopy } from "./copy";
import { DailyAllowance } from "./daily-allowance";
import { ChatSettingsEditor } from "./settings-editor";
import { sheetCopy } from "./sheet-copy";
import { UsageSessions } from "./usage-sessions";
import { ChatUsageTotals } from "./usage-totals";

const COST_DIGITS = 4;
const costFormatter = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "USD",
  minimumFractionDigits: COST_DIGITS,
  maximumFractionDigits: COST_DIGITS,
});

/**
 * Tokens and cost, for the developer only (the queries are SYSTEM_ADMIN-only). Lab scaffolding
 * kept out of the conversation's way: a header button with the running total opens a side sheet
 * with the totals per person and the usage per person and day. Both refresh after each answer.
 */
export function UsageSheet(): ReactElement {
  const totals = trpc.chat.usageByPerson.useQuery();
  const cost = totals.data?.reduce((sum, row) => sum + row.estimatedCostUsd, 0);
  return (
    <Sheet>
      <SheetTrigger render={<Button size="sm" variant="ghost" />}>
        <ChartColumn aria-hidden="true" />
        {elementsCopy.usageButton}
        {cost === undefined ? null : (
          <span className="text-muted-foreground tabular-nums">{costFormatter.format(cost)}</span>
        )}
      </SheetTrigger>
      <SheetPortal>
        <SheetBackdrop />
        <SheetContent size="lg">
          <SheetHeader>
            <SheetTitle>{elementsCopy.usageHeading}</SheetTitle>
            <SheetDescription>{elementsCopy.usageDescription}</SheetDescription>
          </SheetHeader>
          <SheetBody>
            <div className="grid gap-6 pt-4">
              <section className="grid gap-2">
                <h3 className="text-caption font-semibold text-muted-foreground">
                  {elementsCopy.totalsTitle}
                </h3>
                <ChatUsageTotals />
              </section>
              <section className="grid gap-2">
                <h3 className="text-caption font-semibold text-muted-foreground">
                  {sheetCopy.allowanceTitle}
                </h3>
                <DailyAllowance />
              </section>
              <section className="grid gap-2">
                <h3 className="text-caption font-semibold text-muted-foreground">
                  {sheetCopy.sessionsTitle}
                </h3>
                <UsageSessions />
              </section>
              <section className="grid gap-2">
                <h3 className="text-caption font-semibold text-muted-foreground">
                  {labCopy.usageTitle}
                </h3>
                <ChatUsageTable />
              </section>
              <section className="grid gap-2">
                <h3 className="text-caption font-semibold text-muted-foreground">
                  {sheetCopy.settingsTitle}
                </h3>
                <ChatSettingsEditor />
              </section>
            </div>
          </SheetBody>
        </SheetContent>
      </SheetPortal>
    </Sheet>
  );
}
