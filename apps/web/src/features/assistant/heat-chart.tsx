"use client";

import {
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type ReactElement,
  type RefObject,
} from "react";

import copyPt from "../../i18n/pt";
import { ChartReading } from "../analytics/blocks/charts/chart-reading";
import { tick } from "../catalog-blocks/format";
import {
  heatShade,
  isHighlighted,
  markWriter,
  shareText,
  shortAmount,
  wholeOf,
  type Point,
} from "./chart-style";
import type { ChartModel } from "./chart-model";
import { formatAmount } from "./columns";
import styles from "./chart.module.css";

/*
 * Where a measure gathers: one cell for each pair of categories, darker with more. It is a table,
 * so a screen reader walks it as one; the pointer and the arrow keys read it cell by cell.
 */

/** Figures fit in the cells up to this many columns; past it the note has them. */
const ROOMY = 12;
const LONG_NAME = 10;
/** The width of a name's column: that of its characters, up to a limit. */
const CHARACTER_REM = 0.45;
const GAP_REM = 0.75;
const MAX_NAME = 24;
const SHARES: ReadonlySet<string> = new Set(["percent", "both"]);

type Name = { key: string; label: string; point?: Point; column?: string };
type Cell = { value: number | null; point: Point; column: string };
function longest(names: readonly Name[]): number {
  return Math.max(...names.map(({ label }) => label.length));
}

/** The room a text of so many characters takes. */
function remFor(characters: number): string {
  return `${String(characters * CHARACTER_REM + GAP_REM)}rem`;
}

type Grid = { across: Name[]; down: Name[]; at: (row: number, column: number) => Cell | null };

/** The longer names go down the side, where they can be read; time always runs across. */
function gridOf({ rows, series, time }: ChartModel): Grid {
  const points: Name[] = rows.map((point, index) => ({
    key: `${String(index)}-${point.code}`,
    label: tick(point.category),
    point,
  }));
  const parts: Name[] = series.map(({ column, label }) => ({ key: column, label, column }));
  const turned = !time && longest(points) > LONG_NAME && longest(points) > longest(parts);
  const [across, down] = turned ? [parts, points] : [points, parts];
  return {
    across,
    down,
    at: (row, column) => {
      const pair = { ...down[row], ...across[column] };
      if (!pair.point || pair.column === undefined) return null;
      const value = pair.point[pair.column];
      return {
        value: typeof value === "number" ? value : null,
        point: pair.point,
        column: pair.column,
      };
    },
  };
}

function within(at: number, count: number): number {
  return Math.min(Math.max(at, 0), count - 1);
}

type Spot = { row: number; column: number };

const STEPS: ReadonlyMap<string, readonly [number, number]> = new Map([
  ["ArrowRight", [0, 1]],
  ["ArrowLeft", [0, -1]],
  ["ArrowDown", [1, 0]],
  ["ArrowUp", [-1, 0]],
]);

/** The cell an arrow key leads to, stopping at the edges; null for any other key. */
function stepFrom(spot: Spot | null, { key, grid }: { key: string; grid: Grid }): Spot | null {
  const step = STEPS.get(key);
  if (!step) return null;
  if (!spot) return { row: 0, column: 0 };
  return {
    row: within(spot.row + step[0], grid.down.length),
    column: within(spot.column + step[1], grid.across.length),
  };
}

type Extent = { low: number; high: number };

function extentOf({ rows, series }: ChartModel): Extent {
  const values = rows.flatMap((row) =>
    series.flatMap(({ column }) => {
      const value = row[column];
      return typeof value === "number" ? [value] : [];
    }),
  );
  return {
    low: Math.min(...values),
    high: Math.max(...values),
  };
}

function strengthOf(value: number, { low, high }: Extent): number {
  return high === low ? 1 : (value - low) / (high - low);
}

/** What a cell writes: the asked figures, or the value where there is room for it. */
function cellWriter(model: ChartModel, columns: number): (cell: Cell | null) => string {
  const { style, styled } = model;
  const roomy = !styled && columns <= ROOMY;
  const write = markWriter(roomy ? "value" : style.labels, model);
  return (cell) => (cell && write ? write(cell.point, cell.column) : "");
}

type Reading = { title: string; label: string; value: string };

/** A share is of the category in x, as in every divided chart, whichever way the map is turned. */
function amountOf({ value, point }: Cell, { series, style, kind, totals }: ChartModel): string {
  if (value === null) return copyPt.noRecord;
  const written = formatAmount({ value, type: kind });
  if (!SHARES.has(style.labels) || kind === "percent" || !totals) return written;
  const whole = wholeOf(
    point,
    series.map(({ column }) => column),
  );
  return `${written} · ${shareText(value, whole ?? 0)}`;
}

function readingOf(
  { row, column }: Spot,
  { grid, model }: { grid: Grid; model: ChartModel },
): Reading {
  const cell = grid.at(row, column);
  return {
    title: grid.down[row]?.label ?? "",
    label: grid.across[column]?.label ?? "",
    value: cell ? amountOf(cell, model) : copyPt.noRecord,
  };
}

/** The note over a cell, or under it in the first rows. */
function Note({
  spot,
  reading,
  frame,
}: {
  spot: Spot;
  reading: Reading;
  frame: RefObject<HTMLDivElement | null>;
}): ReactElement | null {
  const box = frame.current?.getBoundingClientRect();
  const cell = frame.current
    ?.querySelector(`[data-spot="${String(spot.row)}-${String(spot.column)}"]`)
    ?.getBoundingClientRect();
  if (!box || !cell) return null;
  const below = spot.row < 2;
  const left = `${String(cell.left - box.left + cell.width / 2)}px`;
  const top = `${String((below ? cell.bottom : cell.top) - box.top)}px`;
  return (
    <div
      aria-hidden="true"
      className={styles.note}
      data-below={below ? "" : undefined}
      style={{ "--note-left": left, "--note-top": top } as CSSProperties}
    >
      <ChartReading rows={[reading]} title={reading.title} />
    </div>
  );
}

function Scale({ model, extent }: { model: ChartModel; extent: Extent }): ReactElement {
  const ends = { "--from": heatShade(0), "--to": heatShade(1) } as CSSProperties;
  return (
    <p className={styles.scale}>
      <span className="sr-only">{copyPt.assistantLowest}</span>
      {shortAmount(extent.low, model.kind)}
      <span aria-hidden="true" className={styles.ramp} style={ends} />
      <span className="sr-only">{copyPt.assistantHighest}</span>
      {shortAmount(extent.high, model.kind)}
    </p>
  );
}

function HeatCell({
  spot,
  active,
  text,
  strength,
  faded,
  spoken,
  onActive,
}: {
  spot: Spot;
  active: boolean;
  text: string;
  /** From the lowest value to the highest; null where there is none. */
  strength: number | null;
  faded: boolean;
  /** The whole value, where the cell shows it in short or not at all. */
  spoken: string;
  onActive: (spot: Spot) => void;
}): ReactElement {
  const empty = strength === null;
  const look = {
    "--heat": heatShade(strength ?? 0, faded),
    "--step": spot.row + spot.column,
  } as CSSProperties;
  return (
    <td
      className={styles.cell}
      data-active={active ? "" : undefined}
      data-empty={empty ? "" : undefined}
      data-spot={`${String(spot.row)}-${String(spot.column)}`}
      onPointerEnter={() => onActive(spot)}
      style={look}
    >
      <span aria-hidden="true">{empty ? "—" : text}</span>
      <span className="sr-only">{spoken}</span>
    </td>
  );
}

type Context = { grid: Grid; model: ChartModel; extent: Extent };

function HeatTable({
  context,
  active,
  onActive,
}: {
  context: Context;
  active: Spot | null;
  onActive: (spot: Spot) => void;
}): ReactElement {
  const { grid, model, extent } = context;
  const { highlight } = model.style;
  const write = cellWriter(model, grid.across.length);
  const texts = grid.down.flatMap((_name, row) =>
    grid.across.map((_other, column) => write(grid.at(row, column)).length),
  );
  const widths = {
    "--names": remFor(Math.min(longest(grid.down), MAX_NAME)),
    "--figure": remFor(Math.max(...texts)),
  } as CSSProperties;
  return (
    <table className={styles.grid} style={widths}>
      <colgroup>
        <col className={styles.names} />
        {grid.across.map(({ key }) => (
          <col className={styles.column} key={key} />
        ))}
      </colgroup>
      <thead>
        <tr>
          <td className={styles.corner} />
          {grid.across.map(({ key, label }) => (
            <th key={key} scope="col" title={label}>
              {label}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {grid.down.map((name, row) => (
          <tr key={name.key}>
            <th scope="row" title={name.label}>
              {name.label}
            </th>
            {grid.across.map(({ key }, column) => {
              const cell = grid.at(row, column);
              const value = cell?.value ?? null;
              return (
                <HeatCell
                  active={active?.row === row && active.column === column}
                  faded={highlight.length > 0 && !(cell && isHighlighted(cell.point, highlight))}
                  key={key}
                  onActive={onActive}
                  spoken={readingOf({ row, column }, context).value}
                  spot={{ row, column }}
                  strength={value === null ? null : strengthOf(value, extent)}
                  text={write(cell)}
                />
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function HeatChart({ model, title }: { model: ChartModel; title: string }): ReactElement {
  const [active, setActive] = useState<Spot | null>(null);
  const frame = useRef<HTMLDivElement>(null);
  const context = { grid: gridOf(model), model, extent: extentOf(model) };
  const { grid, extent } = context;
  const reading = active ? readingOf(active, context) : null;
  const onKeyDown = (event: KeyboardEvent): void => {
    const next = stepFrom(active, { key: event.key, grid });
    if (!next) return;
    event.preventDefault();
    setActive(next);
    frame.current
      ?.querySelector(`[data-spot="${String(next.row)}-${String(next.column)}"]`)
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  };
  return (
    <div className={styles.heat} ref={frame}>
      {/* One stop for the Tab key; inside, the arrows go from cell to cell. */}
      <div
        aria-label={title}
        className={styles.scroll}
        onBlur={() => setActive(null)}
        onFocus={() => setActive(active ?? { row: 0, column: 0 })}
        onKeyDown={onKeyDown}
        onPointerLeave={() => setActive(null)}
        role="group"
        tabIndex={0}
      >
        <HeatTable active={active} context={context} onActive={setActive} />
      </div>
      {active && reading ? <Note frame={frame} reading={reading} spot={active} /> : null}
      <span aria-live="polite" className="sr-only" role="status">
        {reading ? `${reading.title}, ${reading.label}: ${reading.value}` : ""}
      </span>
      {model.style.legend === "auto" ? <Scale extent={extent} model={model} /> : null}
    </div>
  );
}
