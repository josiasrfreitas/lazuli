"use client";

import { ChevronDown } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ReactElement, type RefObject } from "react";

import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import styles from "./more-below.module.css";

/** Sub-pixel heights would otherwise leave the sign on at the very end. */
const TOLERANCE = 4;
/** An item this close to the edge sits under the fade: it counts as out of sight. */
const FADE = 56;

/** Part of the visible list that one press scrolls, so the last line read stays in sight. */
const PAGE_SHARE = 0.8;

export type More = {
  ref: RefObject<HTMLUListElement | null>;
  /** There is something under the edge. */
  open: boolean;
  /** Items that start under the fade or past the edge. */
  hidden: number;
  reveal: () => void;
};

/** Watches a scrolling list: whether it continues, and how many items are out of sight. */
export function useMoreBelow(count: number): More {
  const ref = useRef<HTMLUListElement>(null);
  const [state, setState] = useState({ open: false, hidden: 0 });
  const measure = useCallback((): void => {
    const list = ref.current;
    if (!list) return;
    const edge = list.getBoundingClientRect().bottom;
    const open = list.scrollHeight - list.clientHeight - list.scrollTop > TOLERANCE;
    const hidden = [...list.children].filter(
      (item) => item.getBoundingClientRect().top >= edge - FADE,
    ).length;
    setState((current) =>
      current.open === open && current.hidden === hidden ? current : { open, hidden },
    );
  }, []);
  useEffect(() => {
    const list = ref.current;
    if (!list) return;
    const observer = new ResizeObserver(measure);
    observer.observe(list);
    for (const item of list.children) observer.observe(item);
    list.addEventListener("scroll", measure, { passive: true });
    measure();
    return () => {
      observer.disconnect();
      list.removeEventListener("scroll", measure);
    };
  }, [measure, count]);
  return {
    ref,
    ...state,
    reveal: () => {
      const list = ref.current;
      list?.scrollBy({ top: list.clientHeight * PAGE_SHARE, behavior: "smooth" });
    },
  };
}

/** The sign that a list continues: its edge fades and says what is out of sight. */
export function MoreBelow({
  more,
  noun: [one, many],
  onRoom,
}: {
  more: More;
  noun: readonly [string, string];
  /** Makes room before scrolling, while there is room to make. */
  onRoom?: (() => void) | undefined;
}): ReactElement {
  const { open, hidden, reveal } = more;
  const text =
    hidden > 0
      ? formatMessage(copyPt.formatMore, hidden, hidden === 1 ? one : many)
      : copyPt.continuesBelow;
  return (
    <div className={styles.more} data-open={open || undefined}>
      <button onClick={onRoom ?? reveal} tabIndex={-1} type="button">
        {text}
        <ChevronDown aria-hidden="true" className="size-3.5" />
      </button>
    </div>
  );
}
