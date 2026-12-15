"use client";

import { cn } from "@lazuli/ui/lib/utils";
import { Button } from "@lazuli/ui";
import { ArrowUpRight, RefreshCw } from "lucide-react";
import Link from "next/link";
import type { ReactElement, ReactNode } from "react";

import copyPt from "../../../i18n/pt";
import { formatMessage } from "../../../i18n/format-message";
import motion from "../../catalog-blocks/motion.module.css";
import { ReadError } from "../../catalog-blocks/result-states";
import { TweenedValue } from "../card-frame";
import { ShapeBody, type Shape } from "./block-loading";
import type { BlockMeta, ShapedMeta } from "./metas";
import styles from "./blocks.module.css";
import type { Part } from "./use-money";

/*
 * The frame of every fixed block of Analytics and of the Início (issue #365): what it answers, what
 * it counts, at most two headline numbers, the drawing, and the way to the list that resolves it.
 * A block without records is not a card: it becomes one line (`QuietLines`) with what to do.
 */

function OpenList({ href, title }: { href: string; title: string }): ReactElement {
  return (
    <Link
      aria-label={formatMessage(copyPt.formatOpen, title.toLocaleLowerCase("pt-BR"))}
      className={styles.open}
      href={href}
    >
      <ArrowUpRight aria-hidden="true" />
    </Link>
  );
}

function BlockLead({
  figures,
  legend,
  busy,
}: {
  figures?: ReactNode;
  legend?: ReactNode;
  busy: boolean;
}): ReactNode {
  if (!figures && !legend) return null;
  return (
    <div className={cn(styles.lead, motion.enter)} inert={busy}>
      {figures ? <dl className={styles.figures}>{figures}</dl> : null}
      {legend}
    </div>
  );
}

export function Block({
  meta,
  href,
  busy = false,
  loading = false,
  actions,
  figures,
  legend,
  note,
  since = null,
  children,
}: {
  meta: BlockMeta;
  /** The list that resolves what the block shows. */
  href?: string | undefined;
  /** The numbers shown are still those of the period before: dimmed, and nothing opens. */
  busy?: boolean;
  /** Nothing to show yet: `children` is the shape of the block. */
  loading?: boolean;
  actions?: ReactNode;
  figures?: ReactNode;
  legend?: ReactNode;
  /** From when there are records, where the period asked for starts before them. */
  since?: string | null | undefined;
  /** A limit of the numbers the reader must see beside them. */
  note?: string | undefined;
  children: ReactNode;
}): ReactElement {
  const headingId = `bloco-${meta.id}`;
  return (
    <section
      aria-busy={busy || loading}
      aria-labelledby={headingId}
      className={styles.block}
      data-busy={busy}
    >
      <header className={styles.header}>
        <div className={styles.heading}>
          <h2 className={styles.title} id={headingId}>
            {meta.title}
          </h2>
          <p className={styles.caption}>
            <span>{meta.caption}</span>
            {since ? <span> {since}</span> : null}
          </p>
        </div>
        <div className={styles.actions} inert={busy}>
          {actions}
          {href ? <OpenList href={href} title={meta.title} /> : null}
        </div>
      </header>
      <BlockLead busy={busy} figures={figures} legend={legend} />
      {loading ? (
        children
      ) : (
        <div className={cn(styles.body, motion.enter)} inert={busy}>
          {children}
        </div>
      )}
      {note ? <p className={cn(styles.note, motion.enter)}>{note}</p> : null}
    </section>
  );
}

/** A headline number: its label under it, and one comparison. The first one leads. */
export function Figure({
  label,
  value,
  format,
  detail,
  lead = false,
  tone,
  mark,
  href,
}: {
  label: string;
  value: number;
  format: (value: number) => string;
  detail?: ReactNode;
  lead?: boolean;
  tone?: "received" | "spent" | "negative" | undefined;
  /** The colour this number has in the drawing, shown as a dot beside its label. */
  mark?: "confirmed" | "pending" | "quiet" | undefined;
  /** The list that holds exactly this number. */
  href?: string | undefined;
}): ReactElement {
  const name = href && value > 0 ? <Link href={href}>{label}</Link> : label;
  return (
    <div className={styles.figure} data-lead={lead} data-tone={tone}>
      <dt>
        {mark ? <i aria-hidden="true" data-mark={mark} /> : null}
        {name}
      </dt>
      <dd>
        <TweenedValue format={format} value={value} />
      </dd>
      {detail ? <dd className={styles.figureDetail}>{detail}</dd> : null}
    </div>
  );
}

export type LegendMark = "line" | "dashed" | "open" | "column" | "pale";

export function Legend({
  items,
}: {
  items: readonly { label: string; mark: LegendMark; tone?: "received" | "spent" }[];
}): ReactElement {
  return (
    <ul className={styles.legend}>
      {items.map((item) => (
        <li key={item.label}>
          <i aria-hidden="true" data-mark={item.mark} data-tone={item.tone} />
          {item.label}
        </li>
      ))}
    </ul>
  );
}

function ReservedActions({ shape }: { shape: Shape }): ReactElement {
  return (
    <>
      {shape.exports ? <span aria-hidden="true" className={styles.ghostExport} /> : null}
      <span aria-hidden="true" className={styles.open} />
    </>
  );
}

export function BlockLoading({ meta }: { meta: ShapedMeta }): ReactElement {
  return (
    <Block actions={<ReservedActions shape={meta.shape} />} loading meta={meta}>
      <ShapeBody shape={meta.shape} />
    </Block>
  );
}

/** Only this block failed: the message and its retry stand in the room the block had. */
export function BlockFailed({
  meta,
  retry,
}: {
  meta: ShapedMeta;
  retry: () => void;
}): ReactElement {
  return (
    <Block actions={<ReservedActions shape={meta.shape} />} meta={meta}>
      <div className={styles.failed}>
        <ShapeBody hidden shape={meta.shape} />
        <ReadError onRetry={retry} />
      </div>
    </Block>
  );
}

/** One part of a block failed: its own line and retry, with the rest of the block in place. */
export function PartFailed({ text, part }: { text: string; part: Part }): ReactElement {
  return (
    <p className={styles.partFailed}>
      <span>{text}</span>
      <Button disabled={part.retrying} onClick={part.retry} size="sm" variant="secondary">
        <RefreshCw aria-hidden="true" />
        {copyPt.tryAgain}
      </Button>
    </p>
  );
}

/** What a block without records says, and where to record it. */
export type Quiet = { id: string; text: string; action: string; href: string };

/** A block ready to place: a card, or a line when there is nothing to draw; null leaves it out. */
export type Placed =
  | { id: string; card: ReactElement; loading?: boolean }
  | { id: string; quiet: Quiet }
  | null;

/**
 * One line of the page: `lead` gives the first block twice the width of the second, `even` shares
 * it. A block the person may not see, or without records, leaves and the others take its room.
 */
export type BlockRow = { weight?: "lead" | "even"; blocks: readonly Placed[] };

export function BlockGrid({
  rows,
  fill = false,
}: {
  rows: readonly BlockRow[];
  /** The Início: the rows share the height of one screen, so nothing has to be scrolled. */
  fill?: boolean;
}): ReactElement {
  const shown = rows.flatMap(({ weight = "even", blocks }) => {
    const cards = blocks.flatMap((block) => (block && "card" in block ? [block] : []));
    return cards.length > 0 ? [{ weight, cards }] : [];
  });
  const quiet = rows.flatMap(({ blocks }) =>
    blocks.flatMap((block) => (block && "quiet" in block ? [block.quiet] : [])),
  );
  const loading = rows.some(({ blocks }) =>
    blocks.some((block) => block && "card" in block && block.loading),
  );
  return (
    <div className={styles.section}>
      {/* One announcement for the page, however many blocks are on the way. */}
      <p className={styles.srOnly} role="status">
        {loading ? copyPt.loading : copyPt.blocksReady}
      </p>
      {shown.length > 0 ? (
        <div className={styles.rows} data-fill={fill}>
          {shown.map(({ weight, cards }) => (
            <div
              className={styles.row}
              data-count={cards.length}
              data-weight={weight}
              key={cards.map((block) => block.id).join("-")}
            >
              {cards.map((block) => (
                <div className={styles.slot} key={block.id}>
                  {block.card}
                </div>
              ))}
            </div>
          ))}
        </div>
      ) : null}
      {quiet.length > 0 ? (
        <ul className={cn(styles.quiet, motion.stagger)}>
          {quiet.map((line) => (
            <li key={line.id}>
              <span>{line.text}</span>
              <Link href={line.href}>{line.action}</Link>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
