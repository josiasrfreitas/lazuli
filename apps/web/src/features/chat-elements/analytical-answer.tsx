"use client";
import { ChatProgress } from "./chat-progress";
import { useDeferredValue, type ReactElement } from "react";
import copyPt from "../../i18n/pt";
import { formatMessage } from "../../i18n/format-message";
import { compactMonth, formatValue } from "../catalog-blocks/format";
import { Alert, AlertTitle, AlertDescription } from "@lazuli/ui/components/alert";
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
function formulaLabel(name: string): string {
  if (name === "participacao") return "Participação";
  if (name === "variacao") return "Variação";
  return name.replaceAll("_", " ");
}
function periodLabel(period: OkResult["period"], name: string): string {
  let range = name.startsWith("parcela.") ? copyPt.chatAllDueDates : "Sem filtro de período";
  if (period.kind === "semester")
    range = [period.start, period.end]
      .map((value) => formatValue({ value, type: "date" }))
      .join(" a ");
  if (period.kind === "months")
    range =
      period.from === period.to
        ? compactMonth(period.from)
        : formatMessage(
            copyPt.inicioAnswerMonths,
            compactMonth(period.from),
            compactMonth(period.to),
          );
  return range;
}
function measureNote(
  {
    period,
    asOf,
    overdue,
  }: { period: OkResult["period"]; asOf: string | undefined; overdue: boolean },
  name: string,
): string {
  let range = periodLabel(period, name);
  if (name === "parcela.taxa_recebimento")
    range =
      period.kind === "none" ? copyPt.chatAllMatured : formatMessage(copyPt.chatPaidByToday, range);

  if (name.startsWith("pagamento."))
    range =
      period.kind === "none"
        ? "Todos os movimentos até hoje"
        : "Movimentos em " + range + ", até hoje";
  else if (
    name.startsWith("parcela.") &&
    name !== "parcela.taxa_recebimento" &&
    period.kind !== "none"
  )
    range = "Vencimentos em " + range;
  return positionNote(range, { name, period, overdue, asOf });
}
function positionNote(
  label: string,
  {
    name,
    period,
    overdue,
    asOf,
  }: { name: string; period: OkResult["period"]; overdue: boolean; asOf: string | undefined },
): string {
  let range = label;
  if (overdue && name.startsWith("parcela."))
    range = period.kind === "none" ? "Apenas vencimentos em atraso" : range + " · em atraso";
  if (name === "parcela.saldo") range += " · saldo de hoje";
  return asOf ? range.replaceAll("hoje", formatValue({ value: asOf, type: "date" })) : range;
}
function title({ period }: OkResult, analysis: Analysis): string {
  const metrics = analysis.measures.map((field) =>
    field.name === "parcela.previsto" ? "Receita prevista" : field.label,
  );
  const axes = analysis.dimensions
    .map((field) => field.label.toLocaleLowerCase("pt-BR"))
    .join(" e ");
  const range =
    analysis.measures.length === 1
      ? measureNote(
          { period, asOf: analysis.asOf, overdue: analysis.cuts?.includes("OVERDUE") ?? false },
          analysis.measures[0]!.name,
        )
      : "";
  const cuts =
    analysis.cuts?.map((value) =>
      value === "pagador" ? "Pagador selecionado" : localRows([{ situacao: value }])[0]!.situacao,
    ) ?? [];
  return [
    new Intl.ListFormat("pt-BR").format(
      metrics.map((label, index) => (index ? label.toLocaleLowerCase("pt-BR") : label)),
    ) + (axes ? " por " + axes : ""),
    range,
    ...cuts,
  ]
    .filter(Boolean)
    .join(" · ");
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
      ...analysis.measures.map((field) =>
        analysis.measures.length > 1
          ? {
              ...field,
              note: measureNote(
                {
                  period: result.period,
                  asOf: analysis.asOf,
                  overdue: analysis.cuts?.includes("OVERDUE") ?? false,
                },
                field.name,
              ),
            }
          : field,
      ),
      ...analysis.formulas.map(({ name, unit }) => ({
        name,
        unit,
        label: formulaLabel(name),
        note: periodLabel(result.period, name),
      })),
    ],
  };
}
function answerForm(data: Result, analysis: Analysis): ReturnType<typeof preferredForm> {
  const ticket =
    data.measures.length > 1 &&
    analysis.measures.some((metric) => metric.name === "parcela.ticket");
  return preferredForm(data, {
    relationship: analysis.relationship,
    suggested: analysis.form ?? (ticket ? "table" : undefined),
  });
}
function ChartNotes({
  data,
  form,
}: {
  data: Result;
  form: ReturnType<typeof preferredForm>;
}): ReactElement | null {
  if (form === "table" || data.measures.length < 2) return null;
  return (
    <ul className="text-caption text-muted-foreground">
      {data.measures.map((field) => (
        <li key={field.name}>
          {field.label} · {field.note}
        </li>
      ))}
    </ul>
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
  const heading = title(result, analysis);
  const form = answerForm(data, analysis);
  const ready = useDeferredValue(true, !streaming);
  if (!ready && data.rows.length > 0 && form !== "number")
    return <ChatProgress building={form === "table" || form === "pivot" ? "table" : "chart"} />;
  return (
    <div className="grid min-w-0 grid-cols-1 gap-3">
      <h3 key={heading} className={`font-semibold ${motion.enter}`}>
        {heading}
      </h3>
      <ChartNotes data={data} form={form} />
      {analysis.truncated && (
        <p>{formatMessage(copyPt.chatLimitedGroups, String(result.rows.length))}</p>
      )}
      <EnrollmentNotice count={analysis.excludedStudents} />
      {analysis.coverage && <CoverageNotice coverage={analysis.coverage} />}
      {data.rows.length === 0 ? (
        <p>Nenhum resultado neste recorte.</p>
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
      <MeasureDefinitions
        fields={[
          ...analysis.measures,
          ...analysis.formulas.map((field) => ({ ...field, label: formulaLabel(field.name) })),
        ]}
      />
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

function EnrollmentNotice({ count }: { count: number | undefined }): ReactElement | null {
  if (!count) return null;
  return (
    <p>
      {count === 1
        ? "1 aluno ativo sem matrícula vigente não entra nesta conta."
        : `${count} alunos ativos sem matrícula vigente não entram nesta conta.`}
    </p>
  );
}

export function MeasureDefinitions({
  fields,
}: {
  fields: NonNullable<OkResult["definitions"]>;
}): ReactElement | null {
  if (fields.length === 0) return null;
  return (
    <details>
      <summary className="cursor-pointer text-caption font-medium">Definições das medidas</summary>
      <dl>
        {fields.map((field) => (
          <div className="mt-2" key={field.name}>
            <dt className="font-medium">{field.label}</dt>
            <dd>{field.description}</dd>
          </div>
        ))}
      </dl>
    </details>
  );
}
