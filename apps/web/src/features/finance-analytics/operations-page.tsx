"use client";
import { useState } from "react";
import { SegmentedControl, SegmentedControlItem } from "@lazuli/ui";
import { leadSourceLabels } from "@lazuli/validators";
import { trpc } from "~/lib/trpc";
import { formatAttendancePercent, toDateOnlySaoPaulo } from "~/lib/format";
import { EnrollmentProduction } from "./enrollment-production";
import { AnalyticsSections } from "./analytics-sections";
import { ContractClosings } from "./contract-closings";
import { AnalyticsFilters } from "./analytics-filters";
import styles from "./operations.module.css";

import { QueryNotice } from "./query-notice";
import type { RouterOutputs } from "@lazuli/api";
import type { ReactElement } from "react";
const YEAR_DIGITS = 4;
const MIN_YEAR = 2000;
const MAX_YEAR = 2100;
const THIRD_QUARTER = 3;
const FOURTH_QUARTER = 4;
const percent = (count: number, base: number): string =>
  formatAttendancePercent(base ? count / base : null);
export function OperationsPage(): ReactElement {
  const [tab, setTab] = useState("leads");
  const current = Number(toDateOnlySaoPaulo(new Date()).slice(0, YEAR_DIGITS));
  const [year, setYear] = useState(current);
  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <h1>Analytics comercial</h1>
        <label>
          Ano{" "}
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
      <AnalyticsSections
        active={tab}
        setActive={setTab}
        sections={{ leads: "Leads e matrículas", contracts: "Fechamentos" }}
      />
      {tab === "contracts" && <ContractClosings year={year} />}
      {tab === "leads" && (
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
          <h2>Conversão em matrícula</h2>
          <p>
            Leads cadastrados {quarter ? `no ${quarter}º trimestre de` : "em"} {year} que chegaram à
            matrícula até hoje.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <SegmentedControl
            size="sm"
            aria-label="Agrupar conversão"
            value={dimension}
            onValueChange={(value) => {
              if (value) setDimension(value);
            }}
          >
            <SegmentedControlItem value="source">Origem</SegmentedControlItem>
            <SegmentedControlItem value="owner">Responsável atual</SegmentedControlItem>
          </SegmentedControl>
          <AnalyticsFilters label={quarter ? `${quarter}º trimestre` : "Período"}>
            <label>
              Entrada dos leads
              <select value={quarter} onChange={(event) => setQuarter(Number(event.target.value))}>
                <option value={0}>Ano completo</option>
                {[1, 2, THIRD_QUARTER, FOURTH_QUARTER].map((count) => (
                  <option key={count} value={count}>
                    {count}º trimestre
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
            <p>Nenhum lead cadastrado neste período.</p>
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
        <strong>{percent(enrolled, leads)}</strong> · {enrolled} matrículas em {leads} leads
      </p>
      <table>
        <thead>
          <tr>
            <th>{dimension === "source" ? "Origem" : "Responsável"}</th>
            <th>Leads (% do total)</th>
            <th>Matrículas</th>
            <th>Conversão</th>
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
                      aria-label={`Conversão de ${item.label}`}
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
    const sourceLabel = row.source ? leadSourceLabels[row.source] : "Origem não informada";
    const label = source ? sourceLabel : (row.owner ?? "Sem responsável");
    const group = groups.get(key) ?? { label, leads: 0, enrolled: 0 };
    group.leads += row.leads;
    group.enrolled += row.enrolled;
    groups.set(key, group);
  }
  return groups;
}
