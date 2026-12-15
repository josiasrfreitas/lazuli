import { ChatProgress } from "./chat-progress";
import { Button } from "@lazuli/ui/components/button";
import { AnalyticalAnswer, MeasureDefinitions } from "./analytical-answer";
import { DatasetAnswer } from "./dataset-answer";
import type { ChatUIMessage } from "@lazuli/api";
import { Alert, AlertContent, AlertIcon, AlertTitle } from "@lazuli/ui/components/alert";
import { SearchX } from "lucide-react";
import type { ReactElement } from "react";
import {
  CatalogExportButton,
  type CatalogExportRequest,
} from "../../components/catalog-export-button";
import copyPt from "../../i18n/pt";
import { RenderBlocks } from "../catalog-blocks/render-blocks";
import { InvalidRequest, ResultRefusal } from "../catalog-blocks/result-states";
import type { Block, ChartBlock, Results } from "../catalog-blocks/spec";
import { PermissionRefusal } from "./permission-refusal";
import motion from "./motion.module.css";

type Part = ChatUIMessage["parts"][number];
type Read = Extract<Part, { type: "data-catalog" }>;
type ModelBlock = Extract<Part, { type: "data-blocks" }>["data"]["blocks"][number];

function adapt(block: ModelBlock, reads: Read[]): Block {
  if (block.type !== "chart") return block;
  const result = reads.find((read) => read.id === block.result)?.data.result;
  const columns = result?.status === "ok" ? result.columns : [];
  return {
    ...block,
    category: block.x,
    series: block.series.map((series) => ({
      ...series,
      label: columns.find((column) => column.name === series.column)?.label ?? series.label,
    })),
  };
}

export function exportForRead(read: Read, blocks: Block[]): CatalogExportRequest | null {
  const { input, title, result } = read.data;
  if (!input || result?.status !== "ok" || result.rows.length === 0) return null;
  if (!blocks.some((block) => block.type !== "text" && block.result === read.id)) return null;
  const chart = blocks.find(
    (block): block is ChartBlock => block.type === "chart" && block.result === read.id,
  );
  return {
    key: result.item,
    input,
    title: chart?.title || title,
    chart: chart
      ? {
          category: chart.category,
          series: chart.series.map(({ column, mark, axis }) => ({
            column,
            kind: mark,
            ...(chart.layout === "stacked" && mark !== "line" ? { stack: axis ?? "left" } : {}),
          })),
        }
      : null,
  };
}

function limitsTable(block: Block, read: Read): boolean {
  const { result } = read.data;
  return (
    block.type === "table" &&
    block.result === read.id &&
    block.limit !== undefined &&
    result?.status === "ok" &&
    block.limit < result.rows.length
  );
}

function filtersComparison(
  comparison: Extract<Block, { type: "stat" }>["comparison"],
  id: Read["id"],
): boolean {
  return comparison?.result === id && Boolean(comparison?.where?.length);
}

function filtersRead(blocks: Block[], read: Read): boolean {
  const { id } = read;
  return blocks.some((block) => {
    if (block.type === "text") return false;
    if (block.result === id && block.where?.length) return true;
    if (limitsTable(block, read)) return true;
    if (block.type !== "stat") return false;
    return filtersComparison(block.comparison, id);
  });
}

export function readFailed(message: ChatUIMessage | undefined): boolean {
  return (
    message?.parts.some(
      (part) =>
        part.type === "data-catalog" &&
        (!part.data.result ||
          part.data.result.status === "error" ||
          part.data.result.status === "invalid"),
    ) ?? false
  );
}

export type ReadProgress = { streaming?: boolean | undefined; onRetry?: (() => void) | undefined };

export function ReadState({
  read,
  streaming,
  onRetry,
  hasBlocks,
}: { read: Read; hasBlocks: boolean } & ReadProgress): ReactElement | null {
  const { result, title } = read.data;
  if (!result)
    return (
      <PendingRead
        title={title}
        aggregate={read.data.aggregate}
        streaming={streaming}
        onRetry={onRetry}
      />
    );
  if (result.status === "denied") return <ResultRefusal result={result} />;
  if (result.status === "invalid")
    return <ReadFailure message={result.message} onRetry={onRetry} />;
  if (result.status === "error") return <ReadFailure onRetry={onRetry} />;
  if (!hasBlocks && !result.analysis && result.item !== "recebiveis" && result.rows.length > 0)
    return <PendingRead title={title} streaming={streaming} onRetry={onRetry} />;
  return <CompletedRead result={result} streaming={streaming} />;
}

function PendingRead({
  title,
  aggregate,
  streaming,
  onRetry,
}: { title: string; aggregate?: Read["data"]["aggregate"] } & ReadProgress): ReactElement {
  if (!streaming) return <ReadFailure onRetry={onRetry} />;
  return <ChatProgress title={title} aggregate={aggregate} />;
}

function ReadFailure({
  message = copyPt.chatReadFailed,
  onRetry,
}: {
  message?: string;
  onRetry: ReadProgress["onRetry"];
}): ReactElement {
  return (
    <div role="alert" className="grid justify-items-start gap-2">
      <p>{message}</p>
      {onRetry ? (
        <Button size="sm" variant="secondary" onClick={onRetry}>
          {copyPt.tryAgain}
        </Button>
      ) : null}
    </div>
  );
}

function CompletedRead({
  result,
  streaming,
}: {
  streaming: boolean | undefined;
  result: Extract<Read["data"]["result"], { status: "ok" }>;
}): ReactElement | null {
  if (result.rows.length === 0 && !result.analysis?.coverage) return <p>{copyPt.chatEmptyRead}</p>;
  if (result.analysis)
    return <AnalyticalAnswer result={result} analysis={result.analysis} streaming={streaming} />;
  if (result.item === "recebiveis")
    return (
      <>
        <DatasetAnswer result={result} />
        <MeasureDefinitions fields={result.definitions ?? []} />
      </>
    );
  if (!result.model.rows)
    return <p className="text-caption text-muted-foreground">{copyPt.chatWithheld}</p>;
  return null;
}

function isRead(part: Part): part is Read {
  return part.type === "data-catalog";
}

function standaloneText(message: ChatUIMessage): string | null {
  if (message.role !== "assistant") return null;
  const [part, extra] = message.parts.filter(
    (part) => part.type === "text" || part.type === "data-blocks",
  );
  if (!part || extra) return null;
  if (part.type !== "text" && part.data.blocks.length !== 1) return null;
  const block = part.type === "text" ? part : part.data.blocks[0];
  return block?.type === "text" ? block.text : null;
}

export function fixedReply(message: ChatUIMessage): "refusal" | "gap" | null {
  if (message.parts.some(isRead)) return null;
  if (
    message.parts.some(
      (part) => part.type === "data-invalid" || part.type === "data-chart-placeholder",
    )
  )
    return null;
  const text = standaloneText(message);
  if (text === copyPt.chatRevenueRefusal) return "refusal";
  if (text === copyPt.chatCatalogGap) return "gap";
  return null;
}

function CatalogGap(): ReactElement {
  return (
    <div className={motion.enter}>
      <Alert role="note" variant="neutral">
        <AlertIcon>
          <SearchX aria-hidden="true" />
        </AlertIcon>
        <AlertContent>
          <AlertTitle>{copyPt.chatCatalogGap}</AlertTitle>
        </AlertContent>
      </Alert>
    </div>
  );
}

function analyticalRead({ data: { result } }: Read): boolean {
  return result?.status === "ok" && Boolean(result.analysis);
}
function usesColumn(block: Block, { id, name }: { id: string; name: string }): boolean {
  if (block.type === "text") return false;
  if (block.type === "stat" && block.comparison?.result === id && block.comparison.column === name)
    return true;
  if (block.result !== id) return false;
  if (block.type === "table") return block.columns.includes(name);
  if (block.type === "chart")
    return block.category === name || block.series.some((series) => series.column === name);
  return block.column === name;
}

export function BlockDefinitions({
  blocks,
  results,
}: {
  blocks: Block[];
  results: Results;
}): ReactElement {
  const fields = Object.entries(results).flatMap(([id, result]) => {
    if (result.status !== "ok" || result.item === "recebiveis" || result.rows.length === 0)
      return [];
    return (result.definitions ?? [])
      .filter((field) => blocks.some((block) => usesColumn(block, { id, name: field.name })))
      .map((field) => ({ ...field, name: id + "." + field.name }));
  });
  return <MeasureDefinitions fields={fields} />;
}

export function CatalogAnswer({
  message,
  ...progress
}: { message: ChatUIMessage } & ReadProgress): ReactElement | null {
  if (message.role !== "assistant") return null;
  const reply = fixedReply(message);
  if (reply === "gap") return <CatalogGap />;
  if (reply === "refusal") return <PermissionRefusal dataClass="revenue-totals" />;
  const reads = message.parts.filter(isRead);
  const blocks = message.parts.flatMap((part) =>
    part.type === "data-blocks" ? part.data.blocks.map((block) => adapt(block, reads)) : [],
  );
  const invalid = message.parts.some((part) => part.type === "data-invalid");
  if (reads.length === 0 && blocks.length === 0 && !invalid) return null;
  const results: Results = Object.fromEntries(
    reads.flatMap(({ id, data }) => (id && data.result ? [[id, data.result]] : [])),
  );
  return (
    <div className={`grid min-w-0 grid-cols-1 gap-3 ${motion.enter}`}>
      {reads.map((read) => (
        <div className="grid min-w-0 grid-cols-1 gap-2" key={read.id}>
          {!analyticalRead(read) && (
            <p className="text-caption text-muted-foreground">{read.data.title}</p>
          )}
          <ReadState read={read} hasBlocks={blocks.length > 0 || invalid} {...progress} />
        </div>
      ))}
      {invalid ? <InvalidRequest message={copyPt.chatInvalidBlocks} /> : null}
      {blocks.length > 0 ? (
        <RenderBlocks
          layout={{ chart: blocks.some((block) => block.type === "table") ? "sm" : "md" }}
          blocks={blocks}
          results={results}
        />
      ) : null}
      <BlockDefinitions blocks={blocks} results={results} />
      {reads.map((read) => {
        const request = exportForRead(read, blocks);
        return request ? (
          <div key={read.id}>
            <CatalogExportButton
              request={request}
              label={filtersRead(blocks, read) ? copyPt.catalogExportComplete : undefined}
            />
          </div>
        ) : null;
      })}
    </div>
  );
}
