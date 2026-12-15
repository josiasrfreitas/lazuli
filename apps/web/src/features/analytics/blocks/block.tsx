"use client";

import { cn } from "@lazuli/ui/lib/utils";
import { ArrowUpRight } from "lucide-react";
import Link from "next/link";
import type { ReactElement, ReactNode } from "react";

import copyPt from "../../../i18n/pt";
import { formatMessage } from "../../../i18n/format-message";
import motion from "../../catalog-blocks/motion.module.css";
import { ReadError } from "../../catalog-blocks/result-states";
import { TweenedValue } from "../card-frame";
import styles from "./blocks.module.css";

/*
 * The frame of every fixed block of Analytics and of the Início (issue #365): what it answers, what
 * it counts, at most two headline numbers, the drawing, and the way to the list that resolves it.
 * A block without records is not a card: it becomes one line (`QuietLines`) with what to do.
 */

export type BlockMeta = { id: string; title: string; caption: string };

export function Block({
  meta,
  href,
  busy = false,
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
  busy?: boolean;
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
      aria-busy={busy}
      aria-labelledby={headingId}
      className={cn(styles.block, motion.enter)}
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
        <div className={styles.actions}>
          {actions}
          {href ? (
            <Link
              aria-label={formatMessage(copyPt.formatOpen, meta.title.toLocaleLowerCase("pt-BR"))}
              className={styles.open}
              href={href}
            >
              <ArrowUpRight aria-hidden="true" />
            </Link>
          ) : null}
        </div>
      </header>
      {figures || legend ? (
        <div className={styles.lead}>
          {figures ? <dl className={styles.figures}>{figures}</dl> : null}
          {legend}
        </div>
      ) : null}
      <div className={styles.body}>{children}</div>
      {note ? <p className={styles.note}>{note}</p> : null}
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

export function BlockLoading({ meta }: { meta: BlockMeta }): ReactElement {
  return (
    <Block busy meta={meta}>
      <div aria-label={copyPt.loading} className={styles.skeleton} role="status">
        <span className={motion.shimmer} />
        <span className={motion.shimmer} />
      </div>
    </Block>
  );
}

export function BlockFailed({ meta, retry }: { meta: BlockMeta; retry: () => void }): ReactElement {
  return (
    <Block meta={meta}>
      <div className={styles.failed}>
        <ReadError onRetry={retry} />
      </div>
    </Block>
  );
}

/** What a block without records says, and where to record it. */
export type Quiet = { id: string; text: string; action: string; href: string };

/** A block ready to place: a card, or a line when there is nothing to draw; null leaves it out. */
export type Placed = { id: string; card: ReactElement } | { id: string; quiet: Quiet } | null;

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
  return (
    <div className={styles.section}>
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
