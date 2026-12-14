"use client";
import { ChatProgress } from "./chat-progress";
import { useDeferredValue, type ReactElement } from "react";
import copyPt from "../../i18n/pt";
import { formatMessage } from "../../i18n/format-message";
import { compactMonth } from "../catalog-blocks/format";
import { Alert, AlertTitle, AlertDescription } from "@lazuli/ui/components/alert";
import { Answer } from "../agent-answer/answer";
import { validForms, type Result, type Dimension, type Form } from "../agent-answer/contract";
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
function analyticalData(result: OkResult, analysis: Analysis): Result {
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
  return {
    rows,
    dimensions,
    measures: [
      ...analysis.measures,
      ...analysis.formulas.map(({ name, unit, formula }) => ({ name, unit, label: formula })),
    ],
  };
}
function answerForm(data: Result, analysis: Analysis): Form {
  const options = validForms(data);
  const ticket = analysis.measures.some((metric) => metric.name === "parcela.ticket");
  return (
    options.find((option) => option === analysis.form) ??
    (ticket && data.measures.length > 1 ? "table" : options[0]!)
  );
}
function AnalysisScope({
  result,
  analysis,
}: {
  result: OkResult;
  analysis: Analysis;
}): ReactElement {
  const { period } = result;
  return (
    <>
      {analysis.measures.some((metric) => metric.name.startsWith("parcela.")) && (
        <p className="text-caption text-muted-foreground">
          {period.kind === "months"
            ? formatMessage(
                copyPt.inicioAnswerMonths,
                compactMonth(period.from),
                compactMonth(period.to),
              )
            : copyPt.chatAllDueDates}
        </p>
      )}
      {analysis.truncated && (
        <p>{formatMessage(copyPt.chatLimitedGroups, String(result.rows.length))}</p>
      )}
    </>
  );
}
export function AnalyticalAnswer({
  result,
  analysis,
  streaming,
}: {
  result: OkResult;
  analysis: Analysis;
  streaming?: boolean | undefined;
}): ReactElement {
  const data = analyticalData(result, analysis);
  const form = answerForm(data, analysis);
  const ready = useDeferredValue(true, !streaming);
  if (!ready && data.rows.length > 0 && form !== "number")
    return <ChatProgress building={form === "table" || form === "pivot" ? "table" : "chart"} />;
  return (
    <div className="grid min-w-0 grid-cols-1 gap-3">
      <AnalysisScope result={result} analysis={analysis} />
      {analysis.coverage && <CoverageNotice coverage={analysis.coverage} />}
      {data.rows.length === 0 ? (
        <p>Nenhuma pendência neste recorte.</p>
      ) : (
        <Answer result={data} form={form} />
      )}
      {analysis.formulas.length > 0 && (
        <div>
          <strong>Como calculei</strong>
          {analysis.formulas.map((field) => (
            <p key={field.name}>{field.formula}</p>
          ))}
        </div>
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
