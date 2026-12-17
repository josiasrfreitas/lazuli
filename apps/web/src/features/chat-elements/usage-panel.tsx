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
import { costFormatter } from "~/features/chat-usage/cost";
import { ChatUsageTable } from "~/features/chat-lab/usage-table";
import { trpc } from "~/lib/trpc";

import copyPt from "../../i18n/pt";
import { elementsCopy } from "./copy";

import { OwnVersion } from "./own-version";
import { ChatSettingsEditor } from "./settings-editor";
import { sheetCopy } from "./sheet-copy";
import { UsageSessions } from "./usage-sessions";
import { ChatUsageTotals } from "./usage-totals";

/**
 * Tokens and cost, for the developer only (the queries are SYSTEM_ADMIN-only). Lab scaffolding
 * kept out of the conversation's way: a header button with the caller’s weekly cost opens a side sheet
 * with the totals per person and the usage per person and day. Both refresh after each answer.
 */
export function UsageSheet({ simulating = false }: { simulating?: boolean }): ReactElement {
  const cost = trpc.chat.readSettings.useQuery().data?.amounts?.week.estimatedCostUsd;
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
        <SheetContent className="lg:max-w-5xl" size="lg">
          <SheetHeader>
            <SheetTitle>{elementsCopy.usageHeading}</SheetTitle>
            <SheetDescription>{elementsCopy.usageDescription}</SheetDescription>
          </SheetHeader>
          <SheetBody>
            <div className="grid gap-6 py-4">
              {/* First, because it is the only choice here that changes the reader's own Início. */}
              <section className="grid gap-2">
                <h3 className="text-caption font-semibold text-muted-foreground">
                  {copyPt.lapisOwnTitle}
                </h3>
                <OwnVersion simulating={simulating} />
              </section>
              <section className="grid gap-2">
                <h3 className="text-caption font-semibold text-muted-foreground">
                  {elementsCopy.totalsTitle}
                </h3>
                <ChatUsageTotals />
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
