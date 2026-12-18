"use client";

import { cn } from "@lazuli/ui/lib/utils";
import { ArrowDownRight, ArrowUpRight } from "lucide-react";
import type { ReactElement } from "react";

import motion from "../catalog-blocks/motion.module.css";
import { useTweenedNumber } from "../catalog-blocks/use-motion";
import answer from "../inicio/answer/answer.module.css";
import styles from "./assistant.module.css";
import { formatCell } from "./columns";
import type { DataPart } from "./turn";

type NumbersRequest = Extract<DataPart, { type: "numbers" }>;
type NumberItem = NumbersRequest["items"][number];

/** A number as its column reads it, with the unit the server checked. */
function written(value: number, { column, unit }: Pick<NumberItem, "column" | "unit">): string {
  return formatCell(value, { name: column, type: "number", ...(unit ? { unit } : {}) });
}

/** How far it moved and from what. Whether that is good is not for the screen to say. */
function Change({ item }: { item: NumberItem }): ReactElement | null {
  const { compare, difference } = item;
  if (!compare || difference === null) return null;
  const Arrow = difference < 0 ? ArrowDownRight : ArrowUpRight;
  const sign = difference > 0 ? "+" : "";
  return (
    <dd className={styles.change}>
      <span className={styles.difference}>
        {difference === 0 ? null : <Arrow aria-hidden="true" className={styles.changeIcon} />}
        {sign}
        {written(difference, item)}
      </span>
      <span>
        {compare.label}: {written(compare.value, compare)}
      </span>
    </dd>
  );
}

function Figure({ item }: { item: NumberItem }): ReactElement {
  const shown = useTweenedNumber(item.value);
  const whole = Number.isInteger(item.value);
  return (
    <div className={styles.figure}>
      <dt className={styles.figureLabel}>{item.label}</dt>
      <dd className={styles.figureValue}>
        {/* The number that counts up is for the eye; the one that is read is the answer's. */}
        <span aria-hidden="true">{written(whole ? Math.round(shown) : shown, item)}</span>
        <span className="sr-only">{written(item.value, item)}</span>
      </dd>
      <Change item={item} />
    </div>
  );
}

/** One to four numbers side by side, each with what it is compared to. */
export function NumbersPart({ part }: { part: NumbersRequest }): ReactElement {
  return (
    <section className={cn(answer.card, styles.card)}>
      <dl className={cn(styles.figures, motion.stagger)}>
        {part.items.map((item) => (
          <Figure item={item} key={`${item.result}:${item.column}:${item.label}`} />
        ))}
      </dl>
    </section>
  );
}
