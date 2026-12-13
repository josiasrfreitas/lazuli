"use client";
import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import { useState } from "react";
import { Input } from "@lazuli/ui";
import { formatBRLFromCents } from "~/lib/format";
import { trpc } from "~/lib/trpc";
import { QueryNotice } from "./query-notice";
import { AnalyticsFilters } from "./analytics-filters";
import styles from "./operations.module.css";
import type { RouterOutputs } from "@lazuli/api";
import type { ReactElement } from "react";

export function ClassTickets({ year }: { year: number }): ReactElement {
  const first = `${year}-01-01`,
    last = `${year}-12-31`;
  const [selectedDate, setDate] = useState("");
  const [filter, setFilter] = useState("");
  const query = trpc.dashboard.classTickets.useQuery({
    year,
    ...(selectedDate ? { date: selectedDate } : {}),
  });
  const date = selectedDate || query.data?.date || "";
  const rows = query.data?.rows.filter((row) =>
    row.name.toLocaleLowerCase("pt-BR").includes(filter.trim().toLocaleLowerCase("pt-BR")),
  );
  return (
    <section className={styles.panel}>
      <header className={styles.header}>
        <div>
          <h2>{copyPt.averageTicketPerClass}</h2>
          <p>{copyPt.contractualTermsAppliedScholarshipDividedStudentsActiveDate}</p>
        </div>
        <AnalyticsFilters label={copyPt.filters}>
          <label>
            {copyPt.class}
            <Input value={filter} onChange={(event) => setFilter(event.target.value)} />
          </label>
          <label>
            {copyPt.referenceDate}
            <Input
              type="date"
              value={date}
              min={first}
              max={last}
              onChange={(event) => {
                if (event.target.validity.valid && event.target.value) setDate(event.target.value);
              }}
            />
          </label>
        </AnalyticsFilters>
      </header>
      {date && (
        <p>
          {copyPt.positionIn} {date.split("-").toReversed().join("/")}
          {filter && formatMessage(copyPt.formatClass, filter)}
        </p>
      )}
      {rows ? (
        rows.length > 0 ? (
          <TicketTable rows={rows} />
        ) : (
          <p>{copyPt.noClassesClippingPleaseReferAnotherAdjustFilterSearch}</p>
        )
      ) : (
        <QueryNotice failed={query.isError} retry={() => void query.refetch()} />
      )}
    </section>
  );
}

function TicketTable({
  rows,
}: {
  rows: RouterOutputs["dashboard"]["classTickets"]["rows"];
}): ReactElement {
  const active = rows.reduce((sum, row) => sum + row.active, 0);
  const cents = rows.reduce((sum, row) => sum + row.cents, 0);
  const missing = rows.reduce((sum, row) => sum + row.missing, 0);

  return (
    <div className={styles.scroll}>
      <table>
        <thead>
          <tr>
            <th>{copyPt.class}</th>
            <th>{copyPt.occupancy}</th>
            <th>{copyPt.tuitionPayments}</th>
            <th>{copyPt.monthlyRevenuePerStudent}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id}>
              <th>{row.name}</th>
              <td>
                {row.active} / {row.capacity}
              </td>
              <td>{row.missing ? "—" : formatBRLFromCents(row.cents)}</td>
              <td>
                {row.missing ? (
                  <span className={styles.warning}>
                    {row.missing} {copyPt.noAttributableValue}
                  </span>
                ) : (
                  ticketAverage(row)
                )}
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th>{copyPt.classesDisplayed}</th>
            <td>
              {active} {copyPt.enrollments2}
            </td>
            <td>{missing ? "—" : formatBRLFromCents(cents)}</td>
            <td>{active && !missing ? formatBRLFromCents(Math.round(cents / active)) : "—"}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

function ticketAverage(row: RouterOutputs["dashboard"]["classTickets"]["rows"][number]): string {
  return row.active ? formatBRLFromCents(Math.round(row.cents / row.active)) : "—";
}
