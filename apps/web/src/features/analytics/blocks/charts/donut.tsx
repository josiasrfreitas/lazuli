"use client";

import Link from "next/link";
import { useState, type CSSProperties, type KeyboardEvent, type ReactElement } from "react";
import { Cell, Pie, PieChart, ResponsiveContainer } from "recharts";

import { TweenedValue } from "../../card-frame";
import { drawIn, useChartMotion } from "../../../catalog-blocks/use-motion";
import { people, share } from "../format";
import styles from "../blocks.module.css";
import { ChartReading, Swatch } from "./chart-reading";

/** A ring of a few parts of one whole, the total in the middle and each part named beside it. */

export type Slice = {
  key: string;
  label: string;
  value: number;
  color: string;
  /** The list that holds the slice. */
  href?: string | undefined;
};

const GAP = 2;
const TOP = 90;
const TURN = 360;
const HALF = 50;
/** Where a slice's note points, from the center outwards, as a share of the box. */
const RING_REACH = 43;
const PIE_REACH = 30;
/** A total this long takes the smaller size, so it stays inside the hole. */
const LONG_TOTAL = 9;
/** A part under this says so instead of reading 0%. */
const SMALLEST = 0.01;

function shareOf(value: number, total: number): string {
  const part = total > 0 ? value / total : 0;
  return part > 0 && part < SMALLEST ? `<${share(SMALLEST)}` : share(part);
}

/** The middle of a slice, in percent of the box; slices run clockwise from the top. */
function middleOf(
  slices: readonly Slice[],
  { index, reach }: { index: number; reach: number },
): { left: string; top: string; below: boolean } {
  let total = 0;
  let before = 0;
  for (const [position, slice] of slices.entries()) {
    total += slice.value;
    if (position < index) before += slice.value;
  }
  const turn = ((before + (slices[index]?.value ?? 0) / 2) / total) * 2 * Math.PI;
  return {
    left: `${String(HALF + reach * Math.sin(turn))}%`,
    top: `${String(HALF - reach * Math.cos(turn))}%`,
    below: Math.cos(turn) < 0,
  };
}

/** The slice an arrow key leads to, going around; null for any other key. */
function nextSlice(key: string, { from, count }: { from: number; count: number }): number | null {
  if (key === "ArrowRight" || key === "ArrowDown") return (from + 1) % count;
  if (key === "ArrowLeft" || key === "ArrowUp") return (from - 1 + count) % count;
  return null;
}

type PlotProps = {
  drawn: readonly Slice[];
  hole: boolean;
  active: string | null;
  onActive?: ((key: string | null) => void) | undefined;
};

function Plot({ drawn, hole, active, onActive }: PlotProps): ReactElement {
  const motion = drawIn(useChartMotion());
  return (
    <ResponsiveContainer height="100%" minWidth={0} width="100%">
      <PieChart accessibilityLayer={false}>
        <Pie
          {...motion}
          cx="50%"
          cy="50%"
          data={[...drawn]}
          dataKey="value"
          endAngle={TOP - TURN}
          innerRadius={hole ? "74%" : 0}
          nameKey="label"
          onMouseEnter={(_slice, index) => onActive?.(drawn[index]?.key ?? null)}
          onMouseLeave={() => onActive?.(null)}
          outerRadius="98%"
          paddingAngle={hole && drawn.length > 1 ? GAP : 0}
          rootTabIndex={-1}
          startAngle={TOP}
          stroke={hole || drawn.length === 1 ? "none" : "var(--card)"}
          strokeWidth={GAP}
        >
          {drawn.map((slice) => (
            <Cell
              className={styles.slice}
              data-dimmed={active !== null && active !== slice.key ? "" : undefined}
              fill={slice.color}
              key={slice.key}
            />
          ))}
        </Pie>
      </PieChart>
    </ResponsiveContainer>
  );
}

type Reading = { active: string | null; onActive: (key: string | null) => void };

/** The plot with a note on the slice under the pointer, or under the arrow keys. */
function ReadablePlot({
  drawn,
  hole,
  label,
  active,
  onActive,
  valuesOf,
}: Reading & {
  drawn: readonly Slice[];
  hole: boolean;
  label: string;
  valuesOf: (slice: Slice) => string;
}): ReactElement {
  const index = drawn.findIndex((slice) => slice.key === active);
  const read = drawn[index];
  const { below, left, top } = middleOf(drawn, { index, reach: hole ? RING_REACH : PIE_REACH });
  const onKeyDown = (event: KeyboardEvent): void => {
    const next = nextSlice(event.key, { from: index, count: drawn.length });
    if (next === null) return;
    event.preventDefault();
    onActive(drawn[next]?.key ?? null);
  };
  return (
    <div
      aria-label={label}
      className={styles.ringPlot}
      data-readable=""
      onBlur={() => onActive(null)}
      onFocus={() => onActive(active ?? drawn[0]?.key ?? null)}
      onKeyDown={onKeyDown}
      role="application"
      tabIndex={0}
    >
      <Plot active={active} drawn={drawn} hole={hole} onActive={onActive} />
      {read ? (
        <div
          aria-hidden="true"
          className={styles.sliceNote}
          data-below={below ? "" : undefined}
          style={{ "--slice-left": left, "--slice-top": top } as CSSProperties}
        >
          <ChartReading rows={[{ label: read.label, value: valuesOf(read), color: read.color }]} />
        </div>
      ) : null}
      <span aria-live="polite" className={styles.srOnly}>
        {read ? `${read.label}: ${valuesOf(read)}` : ""}
      </span>
    </div>
  );
}

/** What is written beside the drawing. */
export type Figures = {
  /** Each part's share; off when the values are percentages already. */
  shares: boolean;
  total: boolean;
  /** Each part's value; off when only its share was asked for. */
  values?: boolean | undefined;
};
const ALL_FIGURES: Figures = { shares: true, total: true };

type LegendProps = {
  slices: readonly Slice[];
  label: string;
  format: (value: number) => string;
  active: string | null;
  /** What the parts add up to; `unit` names it on the last line. */
  total: number;
  unit: string;
  shares: boolean;
  values: boolean;
  closing: boolean;
  /** Read aloud only: the plot says each part as it is read. */
  hidden: boolean;
};

function Legend(props: LegendProps): ReactElement {
  const { slices, label, format, active, total, unit, shares, values, closing, hidden } = props;
  return (
    <dl aria-label={label} className={hidden ? styles.srOnly : styles.slices}>
      {slices.map((slice) => (
        <div data-active={active === slice.key || undefined} key={slice.key}>
          <dt>
            <Swatch color={slice.color} />
            {slice.href ? <Link href={slice.href}>{slice.label}</Link> : slice.label}
          </dt>
          <dd>
            {values ? format(slice.value) : shareOf(slice.value, total)}
            {values && shares ? <small>{shareOf(slice.value, total)}</small> : null}
          </dd>
        </div>
      ))}
      {closing ? (
        <div data-total="">
          <dt>{unit}</dt>
          <dd>{format(total)}</dd>
        </div>
      ) : null}
    </dl>
  );
}

function RingTotal({
  total,
  unit,
  format,
}: Pick<LegendProps, "total" | "unit" | "format">): ReactElement {
  return (
    <p className={styles.ringTotal} data-long={format(total).length > LONG_TOTAL || undefined}>
      <strong>
        <TweenedValue format={format} value={total} />
      </strong>
      <span>{unit}</span>
    </p>
  );
}

/** The total goes in the hole, or closes the legend of a pie. */
function totalPlace(hole: boolean, { total }: Figures): [inHole: boolean, closing: boolean] {
  return [total && hole, total && !hole];
}

export function Donut({
  slices,
  total,
  unit,
  label,
  format = people,
  size = "small",
  hole = true,
  figures = ALL_FIGURES,
  readable = false,
  legend = true,
}: {
  slices: readonly Slice[];
  total: number;
  unit: string;
  label: string;
  format?: (value: number) => string;
  /** `answer` puts the legend beside the plot, or under it where there is no room. */
  size?: "small" | "large" | "stacked" | "answer";
  /** Without the hole it is a pie, and the total closes the legend. */
  hole?: boolean;
  figures?: Figures;
  /** Each slice answers to the pointer and to the arrow keys. */
  readable?: boolean;
  /** Whether the parts are listed beside the plot. */
  legend?: boolean;
}): ReactElement {
  const [active, setActive] = useState<string | null>(null);
  const drawn = slices.filter((slice) => slice.value > 0);
  const { shares, values = true } = figures;
  const valuesOf = (slice: Slice): string =>
    [
      ...(values ? [format(slice.value)] : []),
      ...(shares ? [shareOf(slice.value, total)] : []),
    ].join(" · ");
  const written = { total, unit, format };
  const [inHole, closing] = totalPlace(hole, figures);
  return (
    <div className={styles.donut} data-size={size}>
      <div className={styles.ring}>
        {readable ? (
          <ReadablePlot
            active={active}
            drawn={drawn}
            hole={hole}
            label={label}
            onActive={setActive}
            valuesOf={valuesOf}
          />
        ) : (
          <div aria-hidden="true" className={styles.ringPlot}>
            <Plot active={null} drawn={drawn} hole={hole} />
          </div>
        )}
        {inHole ? <RingTotal {...written} /> : null}
      </div>
      <Legend
        {...written}
        active={active}
        closing={closing}
        hidden={!legend}
        label={label}
        shares={shares}
        values={values}
        slices={slices}
      />
    </div>
  );
}
