"use client";

import type { ResultRequest, ResultWindow } from "@lazuli/api";
import { useMemo, useState, type ReactElement } from "react";

import type { DrawnChart } from "../../../../../packages/api/scripts/lapis-criativo/layers-drawn";
import { ChartPart } from "../assistant/chart-part";
import type { ChartRequest } from "../assistant/chart-form";
import type { AssistantEngine } from "../assistant/engine";
import { NumbersPart } from "../assistant/numbers-part";
import { TablePart } from "../assistant/table-part";
import { AssistantSource } from "../assistant/use-result";
import type { TurnPart } from "../assistant/turn";
import { LayersChart } from "./layers-chart";

/* A round of the bench: each question with what every level answered, side by side. */

type Part = Exclude<TurnPart, { type: "omitted" }> | DrawnChart | null;
export type RoundRow = {
  level: string;
  round?: number;
  talk: string;
  question: string;
  ok: boolean;
  right: { right: number; of: number } | null;
  problems: string[];
  ms: number;
  costUsd: number;
  error?: string;
  parts: Part[];
  windows: (ResultWindow | null)[];
};

const SECOND = 1000;
const CENT_DIGITS = 5;

/** Reads what the round wrote down, as the server would have answered it. */
function engineOf({ parts, windows }: RoundRow): AssistantEngine {
  const find = ({ result, columns }: ResultRequest): ResultWindow | undefined =>
    windows.find((window, index) => {
      const part = parts[index];
      return (
        window &&
        part &&
        "result" in part &&
        part.result === result &&
        columns.every((name) => window.columns.some((column) => column.name === name))
      );
    }) ?? undefined;
  return {
    async *answer() {},
    read(request) {
      const window = find(request);
      if (!window) return Promise.reject(new Error("Not written down"));
      const { sort, offset, limit } = request;
      const rows = [...window.rows];
      if (sort) {
        const turn = sort.direction === "asc" ? 1 : -1;
        rows.sort(
          (left, right) =>
            turn *
            String(left[sort.column] ?? "").localeCompare(
              String(right[sort.column] ?? ""),
              "pt-BR",
              {
                numeric: true,
              },
            ),
        );
      }
      return Promise.resolve({ ...window, rows: rows.slice(offset, offset + limit) });
    },
  };
}

function Piece({ part }: { part: Part }): ReactElement {
  if (!part) return <p className="m-0 text-caption text-destructive">Peça recusada</p>;
  if ("panels" in part) return <LayersChart chart={part} />;
  if (part.type === "chart") return <ChartPart part={part as ChartRequest} />;
  if (part.type === "table") return <TablePart part={part} />;
  if (part.type === "numbers") return <NumbersPart part={part} />;
  return <p className="m-0 text-control whitespace-pre-wrap">{part.text}</p>;
}

function Answer({ row }: { row: RoundRow }): ReactElement {
  const source = useMemo(
    () => ({ engine: engineOf(row), conversation: "round", restart: () => {} }),
    [row],
  );
  const { level, round, ms, costUsd, right, problems, error, parts } = row;
  const facts = [
    `${(ms / SECOND).toFixed(1)} s`,
    `US$ ${costUsd.toFixed(CENT_DIGITS)}`,
    ...(right ? [`${String(right.right)} de ${String(right.of)} números`] : []),
    ...(problems.length > 0 ? [`${String(problems.length)} recusas`] : []),
  ];
  return (
    <div className="grid min-w-0 content-start gap-3" data-level={level}>
      <p className="m-0 text-caption text-muted-foreground">
        <strong className="text-heading">{round ? `${level} · ${String(round)}ª` : level}</strong>{" "}
        {facts.join(" · ")}
      </p>
      {error ? <p className="m-0 text-caption text-destructive">{error}</p> : null}
      <AssistantSource value={source}>
        {parts.map((part, index) => (
          <Piece key={String(index)} part={part} />
        ))}
      </AssistantSource>
      {problems.map((problem) => (
        <p className="m-0 text-caption text-muted-foreground" key={problem}>
          {problem}
        </p>
      ))}
    </div>
  );
}

export function Round({ rows }: { rows: readonly RoundRow[] }): ReactElement {
  const questions = new Map<string, RoundRow[]>();
  for (const row of rows) {
    const name = `${row.talk}: ${row.question}`;
    questions.set(name, [...(questions.get(name) ?? []), row]);
  }
  return (
    <div className="grid gap-10">
      {[...questions].map(([name, answers]) => (
        <article className="grid min-w-0 gap-3" key={name}>
          <h2 className="m-0 text-panel-title text-heading">{answers[0]?.question}</h2>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,26rem),1fr))] gap-6">
            {answers.map((row) => (
              <Answer key={`${row.level} ${String(row.round)}`} row={row} />
            ))}
          </div>
        </article>
      ))}
    </div>
  );
}

/** Opens the file a round wrote. It stays in the browser. */
export function RoundFile(): ReactElement {
  const [rows, setRows] = useState<RoundRow[]>([]);
  return (
    <div className="grid w-[calc(100vw-3rem)] gap-6">
      <label className="text-caption text-muted-foreground">
        Arquivo da rodada{" "}
        <input
          accept="application/json"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void file.text().then((text) => setRows(JSON.parse(text) as RoundRow[]));
          }}
          type="file"
        />
      </label>
      <Round rows={rows} />
    </div>
  );
}
