"use client";
import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import { useState } from "react";
import { SegmentedControl, SegmentedControlItem } from "@lazuli/ui";
import { leadSourceLabels } from "@lazuli/validators";
import { trpc } from "~/lib/trpc";
import { useStaffAccess } from "~/lib/staff-access-context";
import { formatAttendancePercent, toDateOnlySaoPaulo } from "~/lib/format";
import { EnrollmentProduction } from "./enrollment-production";
import { AnalyticsSections } from "./analytics-sections";
import { ContractClosings } from "./contract-closings";
import { AnalyticsFilters } from "./analytics-filters";
import styles from "./operations.module.css";

import { QueryNotice } from "./query-notice";
import { useAddressParam } from "./use-address-param";
import type { RouterOutputs } from "@lazuli/api";
import type { ReactElement } from "react";
const YEAR_DIGITS = 4;
const MIN_YEAR = 2000;
const MAX_YEAR = 2100;
const THIRD_QUARTER = 3;
const FOURTH_QUARTER = 4;
const percent = (count: number, base: number): string =>
  formatAttendancePercent(base ? count / base : null);
/** The subjects of the page, by their address in `?secao=`. */
const SUBJECTS = { leads: "leads", fechamentos: "contracts" } as const;

/**
 * The commercial analytics. On the single Analytics page it is `embedded`: the page owns the
 * title and the column. The year (`ano`) and the subject (`secao`: leads, fechamentos) live in
 * the address.
 */
/** The subject in `?secao=`, leads unless the address names another; a choice adds an entry. */
function useSubject(): [(typeof SUBJECTS)[keyof typeof SUBJECTS], (next: string) => void] {
  const [subject, setSubject] = useAddressParam("secao");
  const tab = Object.hasOwn(SUBJECTS, subject ?? "")
    ? SUBJECTS[subject as keyof typeof SUBJECTS]
    : "leads";
  const setTab = (next: string): void => {
    const entry = Object.entries(SUBJECTS).find(([, value]) => value === next);
    setSubject(entry?.[0] ?? "", "push");
  };
  return [tab, setTab];
}

/** The year in `?ano=`, the current one unless the address names a plausible year. */
function useYear(): [number, (next: number) => void] {
  const current = Number(toDateOnlySaoPaulo(new Date()).slice(0, YEAR_DIGITS));
  const [yearParam, setYearParam] = useAddressParam("ano");
  const requested = Number(yearParam);
  const year =
    Number.isInteger(requested) && requested >= MIN_YEAR && requested <= MAX_YEAR
      ? requested
      : current;
  return [year, (next) => setYearParam(String(next), "replace")];
}

export function OperationsPage({ embedded = false }: { embedded?: boolean } = {}): ReactElement {
  const [tab, setTab] = useSubject();
  const [year, setYear] = useYear();
  // Contract closings by value are school-level billing; without it only leads remain.
  const closings = useStaffAccess().can("revenue-totals");
  const active = closings ? tab : "leads";
  return (
    <div className={styles.page} data-embedded={embedded}>
      <header className={styles.header}>
        {embedded ? (
          <h2 className="sr-only">{copyPt.commercialAnalytics}</h2>
        ) : (
          <h1>{copyPt.commercialAnalytics}</h1>
        )}
        <label>
          {copyPt.year}{" "}
          <input
            type="number"
            min={2000}
            max={2100}
            key={year}
            defaultValue={year}
            onBlur={(event) => {
              const count = event.target.valueAsNumber;
              if (Number.isInteger(count) && count >= MIN_YEAR && count <= MAX_YEAR) {
                setYear(count);
              } else event.target.value = String(year);
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter") event.currentTarget.blur();
            }}
          />
        </label>
      </header>
      {closings && (
        <AnalyticsSections
          active={active}
          setActive={setTab}
          sections={{ leads: copyPt.leadsAndEnrollments, contracts: copyPt.closures }}
        />
      )}
      {active === "contracts" && <ContractClosings year={year} />}
      {active === "leads" && (
        <>
          <LeadPanel year={year} />
          <EnrollmentProduction key={year} year={year} />
        </>
      )}
    </div>
  );
}
function LeadPanel({ year }: { year: number }): ReactElement {
  const [quarter, setQuarter] = useState(0);
  const query = trpc.dashboard.leadPerformance.useQuery({ year, ...(quarter ? { quarter } : {}) });
  const [dimension, setDimension] = useState("source");
  const groups = groupLeads(query.data, dimension);
  const leads = [...groups.values()].reduce((count, row) => count + row.leads, 0);
  const enrolled = [...groups.values()].reduce((count, row) => count + row.enrolled, 0);
  return (
    <section className={styles.panel}>
      <header className={styles.header}>
        <div>
          <h2>{copyPt.conversionIntoEnrollment}</h2>
          <p>
            {copyPt.registeredLeads} {quarter ? formatMessage(copyPt.formatInQOf, quarter) : "em"}{" "}
            {year} {copyPt.thatHaveReachedTheEnrollmentUntilToday}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <SegmentedControl
            size="sm"
            aria-label={copyPt.groupConversion}
            value={dimension}
            onValueChange={(value) => {
              if (value) setDimension(value);
            }}
          >
            <SegmentedControlItem value="source">{copyPt.source2}</SegmentedControlItem>
            <SegmentedControlItem value="owner">{copyPt.currentResponsible}</SegmentedControlItem>
          </SegmentedControl>
          <AnalyticsFilters
            label={quarter ? formatMessage(copyPt.formatQ, quarter) : copyPt.period}
          >
            <label>
              {copyPt.leadsEntry}
              <select value={quarter} onChange={(event) => setQuarter(Number(event.target.value))}>
                <option value={0}>{copyPt.fullYear}</option>
                {[1, 2, THIRD_QUARTER, FOURTH_QUARTER].map((count) => (
                  <option key={count} value={count}>
                    {count}
                    {copyPt.theQuarter}
                  </option>
                ))}
              </select>
            </label>
          </AnalyticsFilters>
        </div>
      </header>
      {query.data ? (
        <>
          {groups.size === 0 ? (
            <p>{copyPt.noLeadRegisteredInThisPeriod}</p>
          ) : (
            <LeadRates groups={groups} dimension={dimension} leads={leads} enrolled={enrolled} />
          )}
        </>
      ) : (
        <QueryNotice failed={query.isError} retry={() => void query.refetch()} />
      )}
    </section>
  );
}
function LeadRates({
  groups,
  dimension,
  leads,
  enrolled,
}: {
  groups: Map<string, { label: string; leads: number; enrolled: number }>;
  dimension: string;
  leads: number;
  enrolled: number;
}): ReactElement {
  return (
    <div className={styles.scroll}>
      <p className={styles.summary}>
        <strong>{percent(enrolled, leads)}</strong> · {enrolled} {copyPt.enrolmentsIn} {leads}{" "}
        {copyPt.leadsLabel}
      </p>
      <table>
        <thead>
          <tr>
            <th>{dimension === "source" ? copyPt.source2 : copyPt.guardian}</th>
            <th>{copyPt.leadsPercentOfTotal}</th>
            <th>{copyPt.enrollments}</th>
            <th>{copyPt.conversion}</th>
          </tr>
        </thead>
        <tbody>
          {[...groups]
            .toSorted((left, right) => right[1].leads - left[1].leads)
            .map(([key, item]) => (
              <tr key={key}>
                <th>{item.label}</th>
                <td>
                  {item.leads}{" "}
                  <span className="text-caption text-muted-foreground">
                    ({percent(item.leads, leads)})
                  </span>
                </td>
                <td>{item.enrolled}</td>
                <td>
                  <div className={styles.rate}>
                    <meter
                      aria-label={formatMessage(copyPt.formatConversionFor, item.label)}
                      min={0}
                      max={item.leads}
                      value={item.enrolled}
                    />
                    {percent(item.enrolled, item.leads)}
                  </div>
                </td>
              </tr>
            ))}
        </tbody>
      </table>
    </div>
  );
}

function groupLeads(
  rows: RouterOutputs["dashboard"]["leadPerformance"] | undefined,
  dimension: string,
): Map<string, { label: string; leads: number; enrolled: number }> {
  const groups = new Map<string, { label: string; leads: number; enrolled: number }>();
  for (const row of rows ?? []) {
    const source = dimension === "source";
    const key = (source ? row.source : row.ownerId) ?? "unknown";
    const sourceLabel = row.source ? leadSourceLabels[row.source] : copyPt.sourceNotInformed;
    const label = source ? sourceLabel : (row.owner ?? copyPt.unaccountedFor);
    const group = groups.get(key) ?? { label, leads: 0, enrolled: 0 };
    group.leads += row.leads;
    group.enrolled += row.enrolled;
    groups.set(key, group);
  }
  return groups;
}
