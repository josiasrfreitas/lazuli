import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import { PERCENT_SCALE } from "./model";
import type { ReactElement } from "react";
import { useState } from "react";
import { trpc } from "~/lib/trpc";
import { formatDateOnlyBR } from "~/lib/format";
import { AnalyticsRecords } from "../finance-analytics/analytics-records";
import { QueryNotice } from "../finance-analytics/query-notice";
import { ChartLayout, ChartPanel, Picker } from "./controls";
import { demoDemand } from "./demo";
import type { Demand, Period } from "./model";
import styles from "./pedagogical.module.css";

export function DemandSection({
  demo,
  period,
  today,
  expanded,
}: {
  demo: boolean;
  period: Period | undefined;
  today: string;
  expanded: boolean;
}): ReactElement {
  const query = trpc.dashboard.pedagogicalDemand.useQuery(period ? { periodId: period.id } : {}, {
    enabled: !demo,
  });
  const [stage, setStage] = useState("");
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const rows: Demand[] | undefined = demo ? demoDemand(period) : query.data?.rows;
  if (!rows) return <QueryNotice failed={query.isError} retry={() => void query.refetch()} />;
  const active = rows.find((row) => row.id === stage) ?? rows[0];
  if (!active)
    return (
      <ChartPanel title={copyPt.regularQueueAndPpt}>
        <p>
          {copyPt.noCaseInLine} {formatDateOnlyBR(today)}{" "}
          {copyPt.orEntryIntoPptLinkedAllocationPeriod}
        </p>
      </ChartPanel>
    );
  const decisionKey = `${period?.id}/${active.id}`;
  const reason = reasons[decisionKey] ?? "unknown";
  return (
    <>
      <div className={styles.controls}>
        <Picker label={copyPt.stage} value={active.id} options={rows} change={setStage} />
      </div>
      <ChartLayout>
        <QueuePanel rows={rows} active={active} today={today} setStage={setStage} />
        <PptPanel
          demo={demo}
          active={active}
          period={period}
          reason={reason}
          setReason={(reason) => setReasons({ ...reasons, [decisionKey]: reason })}
        />
        <DemandDetail rows={rows} period={period} expanded={expanded} />
      </ChartLayout>
    </>
  );
}
function QueuePanel({
  rows,
  active,
  today,
  setStage,
}: {
  rows: Demand[];
  active: Demand;
  today: string;
  setStage: (id: string) => void;
}): ReactElement {
  const max = Math.max(1, ...rows.map((row) => row.waiting));
  return (
    <ChartPanel
      title={copyPt.regularQueuePerStage}
      note={formatMessage(copyPt.formatPeopleAwaitingPlacementIn, formatDateOnlyBR(today))}
    >
      <div className={styles.bars} data-series="regular">
        {rows.map((row) => (
          <button key={row.id} aria-pressed={active.id === row.id} onClick={() => setStage(row.id)}>
            <span>{row.label}</span>
            <strong>{row.waiting}</strong>
            <svg viewBox="0 0 100 4" preserveAspectRatio="none" aria-hidden="true">
              <rect width="100" height="4" fill="var(--analytics-regular-surface)" />
              <rect
                width={(PERCENT_SCALE * row.waiting) / max}
                height="4"
                fill="var(--analytics-regular)"
              />
            </svg>
          </button>
        ))}
      </div>
      <p>
        {copyPt.theQueueReflectsTheCurrentPosition} {active.unspecified} {copyPt.in} {active.label}{" "}
        {copyPt.theyWaitWithAModalityToDefine}
      </p>
    </ChartPanel>
  );
}
function reasonCounts(
  active: Demand,
  reason: string,
): { attributed: number; direct: number; unknown: number } {
  const attributed = (active.regularReferral ?? 0) + Number(reason === "regular");
  const direct = (active.direct ?? 0) + Number(reason === "direct");
  return { attributed, direct, unknown: active.ppt - attributed - direct };
}
function PptPanel({
  active,
  period,
  demo,
  reason,
  setReason,
}: {
  active: Demand;
  period: Period | undefined;
  demo: boolean;
  reason: string;
  setReason: (reason: string) => void;
}): ReactElement {
  const { attributed, direct, unknown } = reasonCounts(active, reason);
  return (
    <ChartPanel
      title={demo ? copyPt.forwardsToPpt : copyPt.pptEntries}
      note={`${active.label} · ${period?.period ?? copyPt.withoutAcademicPeriod}`}
    >
      <PptTotal active={active} demo={demo} period={period} />
      {period && (
        <div className={styles.breakdown}>
          <div>
            <span>{copyPt.searchForRegularClass}</span>
            <strong>{demo ? attributed : copyPt.noLog}</strong>
          </div>
          <div>
            <span>{copyPt.directChoiceByPpt}</span>
            <strong>{demo ? direct : copyPt.noLog}</strong>
          </div>
          <div>
            <span>{copyPt.reasonNotInformed}</span>
            <strong>{unknown}</strong>
          </div>
        </div>
      )}
      {!demo && <p>{copyPt.theAvailableHistoryRecordsEntryClassNotYetAvailable}</p>}
      {demo && <DemoReason active={active} reason={reason} setReason={setReason} />}
    </ChartPanel>
  );
}
function PptTotal({
  active,
  demo,
  period,
}: {
  active: Demand;
  demo: boolean;
  period: Period | undefined;
}): ReactElement {
  return (
    <div className={styles.ppt}>
      <strong>{period ? active.ppt : "—"}</strong>
      <p>
        {demo
          ? copyPt.peopleReferredDuringTheSemester
          : copyPt.peopleWithAllocationLinkedToEnrollmentInThePeriod}
      </p>
    </div>
  );
}
function DemoReason({
  active,
  reason,
  setReason,
}: {
  active: Demand;
  reason: string;
  setReason: (value: string) => void;
}): ReactElement | null {
  if (active.ppt <= (active.regularReferral ?? 0) + (active.direct ?? 0)) return null;
  return (
    <label className={styles.field}>
      {copyPt.reasonForADemonstrationReferral}
      <select value={reason} onChange={(event) => setReason(event.target.value)}>
        <option value="unknown">{copyPt.weDontKnowYet}</option>
        <option value="regular">{copyPt.searchForRegularClass}</option>
        <option value="direct">{copyPt.directChoiceByPpt}</option>
      </select>
    </label>
  );
}
function DemandDetail({
  rows,
  period,
  expanded,
}: {
  rows: Demand[];
  period: Period | undefined;
  expanded: boolean;
}): ReactElement {
  return (
    <details className={styles.detail} key={String(expanded)} open={expanded}>
      <summary>{copyPt.checkNumbersPerStage}</summary>
      <AnalyticsRecords
        label={copyPt.currentQueueAndPeriodEntries}
        rows={rows}
        columns={[
          { id: "stage", header: copyPt.stage, cell: (row) => row.label },
          {
            id: "waiting",
            header: copyPt.regularQueueToday,
            numeric: true,
            cell: (row) => row.waiting,
          },
          {
            id: "ppt",
            header: formatMessage(copyPt.formatPpt, period?.period ?? copyPt.noPeriod2),
            numeric: true,
            cell: (row) => (period ? row.ppt : "—"),
          },
        ]}
      />
    </details>
  );
}
