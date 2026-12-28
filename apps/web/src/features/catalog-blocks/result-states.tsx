"use client";

import copyPt from "../../i18n/pt";
import {
  Alert,
  AlertContent,
  AlertDescription,
  AlertIcon,
  AlertTitle,
} from "@lazuli/ui/components/alert";
import { Button } from "@lazuli/ui/components/button";
import { cn } from "@lazuli/ui/lib/utils";
import { ChartNoAxesColumn, CircleAlert, Lock, RefreshCw, TriangleAlert } from "lucide-react";
import type { ReactElement } from "react";

import motion from "./motion.module.css";
import type { CatalogResult, DeniedClass } from "./spec";

/*
 * The fixed cards of a read that did not return rows, and the operational states of a view. Their
 * wording comes from here and from the typed result, never from a model, so a refusal reads the
 * same wherever it appears. A refusal names only the data class (ADR 0030): never rows, never
 * whether data exists.
 */

const DATA_NAME: Record<DeniedClass, string> = {
  "revenue-totals": copyPt.analyticsToSchoolRevenueTotals,
  "contracts-receivables": copyPt.analyticsToContractsAndReceivables,
  "teacher-performance": copyPt.analyticsToIndividualTeacherMetrics,
  "staff-records": copyPt.analyticsToStaffRecords,
  "personal-notes": copyPt.analyticsToThisData,
  "student-removal": copyPt.analyticsToThisData,
  expenses: copyPt.analyticsToExpenses,
  administrative: copyPt.analyticsToSchoolAnalytics,
  "pending-validation": copyPt.analyticsToPendingAnalysis,
  client: copyPt.analyticsToThisActionHere,
  procedure: copyPt.analyticsToThisData,
};

/** What a refusal says happened to the data; the chat adds that nothing reached the assistant. */
const NOTHING_READ = copyPt.analyticsNoValuesWereRetrieved;

export function PermissionRefusal({
  dataClass,
  detail = NOTHING_READ,
}: {
  dataClass: DeniedClass;
  detail?: string | undefined;
}): ReactElement {
  return (
    <div className={motion.fade}>
      <Alert role="note" variant="neutral">
        <AlertIcon>
          <Lock aria-hidden="true" />
        </AlertIcon>
        <AlertContent>
          <AlertTitle>
            {copyPt.analyticsYourRoleDoesNotGrantAccess} {DATA_NAME[dataClass]}
          </AlertTitle>
          <AlertDescription>
            {detail} {copyPt.analyticsContactAdministration}
          </AlertDescription>
        </AlertContent>
      </Alert>
    </div>
  );
}

export function InvalidRequest({ message }: { message: string }): ReactElement {
  return (
    <div className={motion.fade}>
      <Alert role="note" variant="warning">
        <AlertIcon>
          <TriangleAlert aria-hidden="true" />
        </AlertIcon>
        <AlertContent>
          <AlertTitle>{copyPt.analyticsCouldNotPrepareThisQuery}</AlertTitle>
          <AlertDescription>{message}</AlertDescription>
        </AlertContent>
      </Alert>
    </div>
  );
}

/**
 * A read that failed unexpectedly; the server logged it without the request's data. The retry sits
 * under the text so it never covers it in a narrow card.
 */
export function ReadError({ onRetry }: { onRetry?: (() => void) | undefined }): ReactElement {
  return (
    <div className={motion.fade}>
      <Alert variant="destructive">
        <AlertIcon>
          <CircleAlert aria-hidden="true" />
        </AlertIcon>
        <AlertContent>
          <AlertTitle>{copyPt.analyticsCouldNotLoadThisData}</AlertTitle>
          <AlertDescription>{copyPt.analyticsOtherViewsAreStillAvailable}</AlertDescription>
          {onRetry ? (
            <Button className="mt-3" onClick={onRetry} size="sm" variant="secondary">
              <RefreshCw aria-hidden="true" />
              {copyPt.tryAgain}
            </Button>
          ) : null}
        </AlertContent>
      </Alert>
    </div>
  );
}

/** The card that replaces a block whose result is not `ok`. */
export function ResultRefusal({
  result,
  onRetry,
  deniedDetail,
}: {
  result: Exclude<CatalogResult, { status: "ok" }>;
  onRetry?: (() => void) | undefined;
  deniedDetail?: string | undefined;
}): ReactElement {
  if (result.status === "denied")
    return <PermissionRefusal dataClass={result.dataClass} detail={deniedDetail} />;
  if (result.status === "invalid") return <InvalidRequest message={result.message} />;
  return <ReadError onRetry={onRetry} />;
}

/** A view while its read is pending: the frame of its blocks, with a sweep. */
export function ViewLoading({
  chartHeight = "md",
}: {
  chartHeight?: "sm" | "md" | "lg" | undefined;
}): ReactElement {
  const height = { sm: "h-36", md: "h-52", lg: "h-72" }[chartHeight];
  return (
    <div
      aria-busy="true"
      aria-label={copyPt.loading}
      className={cn("grid gap-4", motion.fade)}
      role="status"
    >
      <div className="flex gap-8">
        <div className="grid gap-2">
          <span className={cn("block h-3 w-24 rounded-sm bg-muted", motion.shimmer)} />
          <span className={cn("block h-8 w-32 rounded-sm bg-muted", motion.shimmer)} />
        </div>
        <div className="grid gap-2">
          <span className={cn("block h-3 w-20 rounded-sm bg-muted", motion.shimmer)} />
          <span className={cn("block h-8 w-24 rounded-sm bg-muted", motion.shimmer)} />
        </div>
      </div>
      <span className={cn("block w-full rounded-md bg-muted", height, motion.shimmer)} />
    </div>
  );
}

/** Nothing for the period; `when` carries its preposition ("no semestre 2026.2", "hoje"). */
export function ViewEmpty({ when }: { when: string }): ReactElement {
  return (
    <div className={cn("grid justify-items-center gap-2 px-4 py-8 text-center", motion.fade)}>
      <ChartNoAxesColumn aria-hidden="true" className="size-5 text-muted-foreground" />
      <p className="text-control font-semibold text-heading">
        {copyPt.analyticsNoRecords} {when}
      </p>
      <p className="max-w-80 text-caption text-muted-foreground">{copyPt.analyticsEmptyHint}</p>
    </div>
  );
}
