"use client";

import copyPt from "../../../i18n/pt";
import { formatMessage } from "../../../i18n/format-message";
import type { ChatUIMessage } from "@lazuli/api";
import { Button } from "@lazuli/ui/components/button";
import { cn } from "@lazuli/ui/lib/utils";
import { Pin, PinOff } from "lucide-react";
import type { ReactElement, ReactNode } from "react";

import { CatalogExportButton } from "../../../components/catalog-export-button";
import motion from "../../catalog-blocks/motion.module.css";
import { compactMonth } from "../../catalog-blocks/format";
import { InvalidRequest } from "../../catalog-blocks/result-states";
import type { Block, CatalogResult, ChartBlock, Results } from "../../catalog-blocks/spec";
import {
  exportForRead,
  fixedReply,
  ReadState,
  BlockDefinitions,
  type ReadProgress,
} from "../../chat-elements/catalog-answer";
import { ChatProgress } from "../../chat-elements/chat-progress";
import type { PinnedRead } from "../home/preferences";
import { AnswerBody } from "./answer-body";
import styles from "./answer.module.css";

/*
 * An answer of the Início's conversation as one framed piece (issue #365), in the language of the
 * workshop's composition A (`inicio-workshop/chat/transcript.tsx`: the blocks inside one card on
 * the card tone, the spreadsheet at its foot): a header with what was read and the period it
 * covers, the body (`answer-body.tsx`), and a footer with "Fixar no Início" and "Baixar planilha".
 *
 * A sibling of `chat-elements/catalog-answer.tsx` (PR 384), reading the same message parts
 * (`data-catalog`, `data-blocks`, `data-invalid`). What should move into it once 384 lands: the
 * frame and header, `AnswerBody` in place of `RenderBlocks`, and the footer actions.
 */

type Part = ChatUIMessage["parts"][number];
type Read = Extract<Part, { type: "data-catalog" }>;
type ModelBlock = Extract<Part, { type: "data-blocks" }>["data"]["blocks"][number];

/** The chat's block spec names the chart's category `x`; the renderer calls it `category`. */
function adapt(block: ModelBlock, reads: readonly Read[]): Block {
  if (block.type !== "chart") return block;
  const result = reads.find((read) => read.id === block.result)?.data.result;
  const columns = result?.status === "ok" ? result.columns : [];
  return {
    type: "chart",
    result: block.result,
    title: block.title,
    layout: block.layout,
    where: block.where,
    category: block.x,
    series: block.series.map((series) => ({
      column: series.column,
      mark: series.mark,
      axis: series.axis,
      label: series.label ?? columns.find((column) => column.name === series.column)?.label,
    })),
  };
}

/** "Semestre 2026.2", "jan/2025 a dez/2026", or nothing for a position of today. */
export function appliedPeriodLabel(result: CatalogResult | undefined): string | null {
  if (result?.status !== "ok") return null;
  if (result.analysis?.measures.some((metric) => metric.name.startsWith("parcela."))) return null;
  const { period } = result;
  if (period.kind === "semester") return formatMessage(copyPt.analyticsSemester, period.name);
  if (period.kind === "months")
    return formatMessage(
      copyPt.inicioAnswerMonths,
      compactMonth(period.from),
      compactMonth(period.to),
    );
  return copyPt.analyticsAsOfToday;
}

export type AnswerParts = {
  title: string;
  reads: Read[];
  blocks: Block[];
  results: Results;
  invalid: boolean;
};

export function answerParts(message: ChatUIMessage): AnswerParts | null {
  if (message.role !== "assistant") return null;
  const reads = message.parts.filter((part): part is Read => part.type === "data-catalog");
  const blocks = message.parts.flatMap((part) =>
    part.type === "data-blocks" ? part.data.blocks.map((block) => adapt(block, reads)) : [],
  );
  const invalid = message.parts.some((part) => part.type === "data-invalid");
  if (fixedReply(message)) return null;
  if (reads.length === 0 && blocks.length === 0 && !invalid) return null;
  const results: Results = Object.fromEntries(
    reads.flatMap(({ id, data }) => (id && data.result ? [[id, data.result]] : [])),
  );
  const chart = blocks.find((block): block is ChartBlock => block.type === "chart");
  return {
    title: chart?.title || reads[0]?.data.title || copyPt.inicioAnswerTitle,
    reads,
    blocks,
    results,
    invalid,
  };
}

/** What a pin of this answer keeps: its reads (key and input) and blocks, never rows. */
export function pinnedReads(parts: AnswerParts): PinnedRead[] | null {
  const reads = parts.reads.flatMap((read) => {
    const input = read.data.input;
    const key = read.data.result?.status === "ok" ? read.data.result.item : undefined;
    return read.id && key && input ? [{ id: read.id, key, input }] : [];
  });
  return reads.length > 0 && reads.length === parts.reads.length ? reads : null;
}

export type PinControl = { pinned: boolean; toggle: () => void; full: boolean };

/** Whether a block shows only some rows of a read: its spreadsheet then says it is the complete one. */
type AnswerRead = AnswerParts["reads"][number];

/** A table that shows fewer rows than its read returned (the spreadsheet has them all). */
function limitsTable(block: Block, read: AnswerRead): boolean {
  const { result } = read.data;
  return (
    block.type === "table" &&
    block.result === read.id &&
    block.limit !== undefined &&
    result?.status === "ok" &&
    block.limit < result.rows.length
  );
}

/**
 * Whether the answer shows only part of a read (a filter, a comparison filter or a table limit): its
 * spreadsheet then says it is the complete one. Mirrors `chat-elements/catalog-answer`.
 */
function filtersComparison(block: Block, id: AnswerRead["id"]): boolean {
  return (
    block.type === "stat" &&
    block.comparison?.result === id &&
    Boolean(block.comparison?.where?.length)
  );
}

function filtersRead(blocks: readonly Block[], read: AnswerRead): boolean {
  return blocks.some((block) => {
    if (block.type === "text") return false;
    if (block.result === read.id && block.where?.length) return true;
    return limitsTable(block, read) || filtersComparison(block, read.id);
  });
}

function PinButton({ pin }: { pin: PinControl | undefined }): ReactElement | null {
  if (!pin) return null;
  const refused = !pin.pinned && pin.full;
  return (
    <Button
      aria-pressed={pin.pinned}
      disabled={refused}
      onClick={pin.toggle}
      size="sm"
      title={refused ? copyPt.inicioPinFull : undefined}
      variant="ghost"
    >
      {pin.pinned ? (
        <PinOff aria-hidden="true" className={motion.swap} key="off" />
      ) : (
        <Pin aria-hidden="true" className={motion.swap} key="on" />
      )}
      {pin.pinned ? copyPt.inicioUnpin : copyPt.inicioPin}
    </Button>
  );
}

/** One spreadsheet action per read that can be exported. */
function readExports(parts: AnswerParts): ReactNode {
  const actions = parts.reads.map((read) => {
    const request = exportForRead(read, parts.blocks);
    return request ? (
      <CatalogExportButton
        key={read.id}
        label={filtersRead(parts.blocks, read) ? copyPt.catalogExportComplete : undefined}
        request={request}
      />
    ) : null;
  });
  return actions.some(Boolean) ? actions : null;
}

function AnswerFooter({
  pin,
  exports,
}: {
  pin: PinControl | undefined;
  exports: ReactNode;
}): ReactElement | null {
  if (!pin && !exports) return null;
  return (
    <footer className={styles.footer}>
      <PinButton pin={pin} />
      <span className={styles.footerEnd}>{exports}</span>
    </footer>
  );
}

/** The card an answer will fill, from the moment the question is sent. */
export function AnswerPending(): ReactElement {
  return (
    <section className={cn(styles.card, motion.enter)} data-answer-pending>
      <header aria-hidden="true" className={styles.header}>
        <span className={styles.titleLoading} />
      </header>
      <ChatProgress />
    </section>
  );
}

export function AnswerCard({
  entering = false,
  message,
  pin,
  exportSlot,
  ...progress
}: {
  /** Rises into place; a card that takes over from `AnswerPending` is already there. */
  entering?: boolean;
  message: ChatUIMessage;
  /** "Fixar no Início" for an answer whose reads can run again; absent otherwise. */
  pin?: PinControl | undefined;
  /** Replaces the spreadsheet action (the laboratory's scenario answers have no real read). */
  exportSlot?: ReactNode;
} & ReadProgress): ReactElement | null {
  const parts = answerParts(message);
  if (parts === null) return null;
  const period = appliedPeriodLabel(parts.reads[0]?.data.result);
  return (
    <section aria-label={parts.title} className={cn(styles.card, entering && motion.enter)}>
      <header className={styles.header}>
        <h3 className={styles.title}>{parts.title}</h3>
        {period ? <p className={styles.meta}>{period}</p> : null}
      </header>
      {parts.reads.map((read) => (
        <ReadState
          key={read.id}
          read={read}
          hasBlocks={parts.blocks.length > 0 || parts.invalid}
          {...progress}
        />
      ))}
      {parts.invalid ? <InvalidRequest message={copyPt.chatInvalidBlocks} /> : null}
      {parts.blocks.length > 0 ? (
        <AnswerBody
          blocks={parts.blocks}
          chart={parts.blocks.some((block) => block.type === "table") ? "sm" : "md"}
          emptyWhen={copyPt.chatQueryPeriod}
          label={parts.title}
          results={parts.results}
        />
      ) : null}
      <BlockDefinitions blocks={parts.blocks} results={parts.results} />
      <AnswerFooter exports={exportSlot ?? readExports(parts)} pin={pin} />
    </section>
  );
}
