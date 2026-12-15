"use client";

import type { ReactElement } from "react";

import copyPt from "../../../i18n/pt";
import { formatMessage } from "../../../i18n/format-message";
import { cn } from "@lazuli/ui/lib/utils";
import styles from "./blocks.module.css";

/*
 * A block before its numbers: the same boxes the block will fill, drawn with its own classes over
 * figure spaces, so the size is the final one and nothing moves when the data arrives. It only
 * appears when the read takes a moment; a fast one never blinks.
 */

export type Shape = {
  /** Each headline number as wide as its value and its label, in characters. */
  figures?: readonly { value: number; label: number; detail?: string }[];
  /** The legend's names, as wide as the final ones. */
  legend?: readonly string[];
  body: Body;
  note?: string;
  /** The block offers its spreadsheet beside the title. */
  exports?: boolean;
};

type Body =
  | { kind: "plot" }
  | { kind: "ring"; size: "small" | "large" | "stacked"; parts: number; detail?: number }
  | { kind: "bars"; rows: number; columns?: boolean; total?: boolean }
  | { kind: "pairs"; rows: number };

/** One bar for each month, in one path: a drawing that says "columns", not any amount. */
const COLUMNS =
  "M3 100V48h4V100zM11 100V36h4V100zM19 100V42h4V100zM27 100V28h4V100zM35 100V40h4V100zM43 100V22h4V100zM51 100V34h4V100zM59 100V16h4V100zM67 100V30h4V100zM75 100V24h4V100zM83 100V12h4V100zM91 100V52h4V100z";
const NAME = 11;
const VALUE = 9;

/** The numbers of the comparison line, so its width and its wrap are the final ones. */
export const SAME_DAYS = formatMessage(copyPt.blocksSameDays, "00/00", "−00%");

const keys = (count: number): number[] => Array.from({ length: count }, (_item, index) => index);

/** A word not known yet: figure spaces, as wide as digits, under a soft bar. */
function Ghost({ size, text }: { size?: number; text?: string }): ReactElement {
  return <span className={styles.ghost}>{text ?? " ".repeat(size ?? NAME)}</span>;
}

function Bars({ rows, columns, total }: Extract<Body, { kind: "bars" }>): ReactElement {
  return (
    <>
      {total ? <span className={styles.stack} data-ghost="" data-size="lead" /> : null}
      <div className={styles.ranks} data-flow={columns ? "columns" : undefined} role="presentation">
        {keys(rows).map((row) => (
          <div className={styles.rank} key={row}>
            <span className={styles.rankLabel}>
              <Ghost size={NAME} />
            </span>
            <span className={total ? styles.stackValue : styles.rankValue}>
              <Ghost size={VALUE} />
            </span>
            <span className={total ? styles.stack : styles.track} data-ghost="" data-size="row" />
          </div>
        ))}
      </div>
    </>
  );
}

function Pairs({ rows }: { rows: number }): ReactElement {
  return (
    <div className={styles.pairs}>
      <div className={styles.pairHead}>
        <span>
          <Ghost size={7} />
        </span>
        <span>
          <Ghost size={5} />
        </span>
      </div>
      <div className={styles.ranks}>
        {keys(rows).map((row) => (
          <div className={styles.pair} key={row}>
            <span className={styles.rankLabel}>
              <Ghost size={NAME} />
            </span>
            <span className={styles.pairBars}>
              <span className={styles.pairBar} data-ghost="" />
              <span className={styles.pairBar} data-ghost="" />
            </span>
            <span className={styles.pairValue}>
              <Ghost size={1} />
            </span>
            <span className={styles.pairValue}>
              <Ghost size={1} />
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

function Ring({ size, parts, detail }: Extract<Body, { kind: "ring" }>): ReactElement {
  return (
    <>
      <div className={styles.donut} data-size={size}>
        <div className={styles.ring}>
          <span className={styles.ghostRing} />
        </div>
        <div className={styles.slices}>
          {keys(parts).map((part) => (
            <div key={part}>
              <Ghost size={VALUE} />
              <Ghost size={6} />
            </div>
          ))}
        </div>
      </div>
      {detail ? (
        <div className={styles.detail}>
          <h3>
            <Ghost />
          </h3>
          <ul>
            {keys(detail).map((row) => (
              <li key={row}>
                <Ghost size={NAME} />
                <Ghost size={VALUE} />
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </>
  );
}

function Columns(): ReactElement {
  return (
    <div className={styles.plot}>
      <svg height="100%" preserveAspectRatio="none" viewBox="0 0 100 100" width="100%">
        <path className={styles.ghostColumn} d={COLUMNS} />
      </svg>
    </div>
  );
}

function Drawing({ body }: { body: Body }): ReactElement {
  if (body.kind === "bars") return <Bars {...body} />;
  if (body.kind === "pairs") return <Pairs rows={body.rows} />;
  return body.kind === "ring" ? <Ring {...body} /> : <Columns />;
}

/** `hidden` keeps the room of the block under its failure, without drawing anything. */
export function ShapeBody({
  shape,
  hidden = false,
}: {
  shape: Shape;
  hidden?: boolean;
}): ReactElement {
  return (
    <div aria-hidden="true" className={cn(styles.ghosts, hidden && styles.ghostsHidden)}>
      {shape.figures ? (
        <div className={styles.lead}>
          <dl className={styles.figures}>
            {shape.figures.map((figure, index) => (
              <div className={styles.figure} data-lead={index === 0} key={figure.label}>
                <dt>
                  <Ghost size={figure.label} />
                </dt>
                <dd>
                  <Ghost size={figure.value} />
                </dd>
                {figure.detail ? (
                  <dd className={styles.figureDetail}>
                    <Ghost text={figure.detail} />
                  </dd>
                ) : null}
              </div>
            ))}
          </dl>
          {shape.legend ? (
            <ul className={styles.legend}>
              {shape.legend.map((name) => (
                <li key={name}>
                  <i data-mark="column" />
                  <Ghost text={name} />
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
      <div className={styles.body}>
        <Drawing body={shape.body} />
      </div>
      {shape.note ? (
        <p className={styles.note}>
          <Ghost text={shape.note} />
        </p>
      ) : null}
    </div>
  );
}
