"use client";
import { Alert, AlertTitle, AlertDescription } from "@lazuli/ui/components/alert";
import type { ReactElement } from "react";
import { Answer } from "../agent-answer/answer";
import { preferredForm } from "../agent-answer/presentation";
import motion from "./motion.module.css";
import { type Result, type Dimension } from "../agent-answer/contract";
import type { OkResult } from "../catalog-blocks/spec";
import { localRows } from "./dataset-answer";

type Analysis = NonNullable<OkResult["analysis"]>;
const months = 12;
const percent = 100;
function periods(values: string[], monthly: boolean): string[] {
  const sorted = values.toSorted();
  if (sorted.length < 2) return sorted;
  const ordinal = (value: string): number =>
    monthly
      ? Number(value.split("-")[0]) * months + Number(value.split("-")[1]) - 1
      : Number(value);
  const start = ordinal(sorted[0]!);
  const end = ordinal(sorted.at(-1)!);
  return Array.from({ length: end - start + 1 }, (_value, index) => {
    const current = start + index;
    return monthly
      ? String(Math.floor(current / months)) + "-" + String((current % months) + 1).padStart(2, "0")
      : String(current);
  });
}
function month(value: string): string {
  const date = new Date(value + "-01T00:00:00Z");
  return (
    date.toLocaleString("pt-BR", { month: "short", timeZone: "UTC" }).replace(".", "") +
    "/" +
    date.getUTCFullYear()
  );
}
function formulaLabel(name: string): string {
  if (name === "participacao") return "Participação";
  if (name === "variacao") return "Variação";
  return name.replaceAll("_", " ");
}
function title({ period }: OkResult, analysis: Analysis): string {
  const metrics = analysis.measures.map((field) =>
    field.name === "parcela.previsto" ? "Receita prevista" : field.label,
  );
  const axes = analysis.dimensions
    .map((field) => field.label.toLocaleLowerCase("pt-BR"))
    .join(" e ");
  let range = "Sem filtro de período";
  if (period.kind === "semester") range = period.name;
  if (period.kind === "months")
    range = [...new Set([period.from, period.to])].map((value) => month(value)).join(" a ");
  const cuts =
    analysis.cuts?.map((value) =>
      value === "pagador" ? "Pagador selecionado" : localRows([{ situacao: value }])[0]!.situacao,
    ) ?? [];
  return [
    metrics.map((label, index) => (index ? label.toLocaleLowerCase("pt-BR") : label)).join(" e ") +
      (axes ? " por " + axes : ""),
    range,
    ...cuts,
  ].join(" · ");
}
export function AnalyticalAnswer({
  result,
  analysis,
}: {
  result: OkResult;
  analysis: Analysis;
}): ReactElement {
  const rows = localRows(result.rows).map((row) => {
    const values = { ...row };
    for (const field of analysis.measures) {
      const value = row[field.name];
      if (field.unit === "ratio" && typeof value === "number") values[field.name] = value / percent;
    }
    return values;
  });
  const dimensions = analysis.dimensions.map(({ name, label, kind }): Dimension => {
    const values = [...new Set(rows.map((row) => String(row[name])))];
    const field = { name, label, cardinality: values.length };
    return kind === "time"
      ? { ...field, kind, periods: periods(values, name === "mes") }
      : { ...field, kind };
  });
  const data: Result = {
    rows,
    dimensions,
    measures: [
      ...analysis.measures,
      ...analysis.formulas.map(({ name, unit }) => ({
        name,
        unit,
        label: formulaLabel(name),
      })),
    ],
  };
  const form = preferredForm(data, {
    relationship: analysis.relationship,
    suggested: analysis.form,
  });
  const heading = title(result, analysis);
  return (
    <div className="grid min-w-0 grid-cols-1 gap-3">
      <h3 key={heading} className={`font-semibold ${motion.enter}`}>
        {heading}
      </h3>
      {analysis.coverage && <CoverageNotice coverage={analysis.coverage} />}
      {rows.length === 0 ? (
        <p>Nenhuma pendência neste recorte.</p>
      ) : (
        <Answer result={data} form={form} />
      )}
      {analysis.formulas.length > 0 && (
        <p
          key={JSON.stringify(analysis.formulas)}
          className={`text-caption text-muted-foreground ${motion.enter}`}
        >
          <strong>Como calculei</strong> ·{" "}
          {analysis.formulas.map((field) => field.formula).join(" · ")}
        </p>
      )}
      <details>
        <summary className="cursor-pointer font-medium">Definições das medidas</summary>
        <dl>
          {analysis.measures.map((field) => (
            <div className="mt-2" key={field.name}>
              <dt className="font-medium">{field.label}</dt>
              <dd>{field.description}</dd>
            </div>
          ))}
        </dl>
      </details>
    </div>
  );
}

function CoverageNotice({
  coverage,
}: {
  coverage: NonNullable<Analysis["coverage"]>;
}): ReactElement {
  const { unavailable, restricted, filtered } = coverage;
  return (
    <Alert role="note" variant="warning">
      <AlertTitle>Resultado parcial</AlertTitle>
      {unavailable.length > 0 && (
        <AlertDescription>Filas indisponíveis — {unavailable.join(", ")}.</AlertDescription>
      )}
      {restricted.length > 0 && (
        <AlertDescription>Sem permissão para consultar — {restricted.join(", ")}.</AlertDescription>
      )}
      {filtered.length > 0 && (
        <AlertDescription>
          Grupos ou itens filtrados pelo recorte — {filtered.join(", ")}.
        </AlertDescription>
      )}
    </Alert>
  );
}
