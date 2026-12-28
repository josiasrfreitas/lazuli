"use client";
import { useId, useLayoutEffect, useRef, type ReactElement, type RefObject } from "react";
import { SegmentedControl, SegmentedControlItem } from "@lazuli/ui";
import styles from "./inputs.module.css";

/**
 * One line when all options fit in it, two even columns when they do not. It is measured before
 * anything is painted, as if every option were the chosen one, so neither opening the panel nor
 * choosing makes it change.
 */
function useFit(options: string): RefObject<HTMLDivElement | null> {
  const field = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = field.current;
    const around = element?.parentElement;
    if (!element || !around) return;
    const fit = (): void => {
      element.dataset["fit"] = "measure";
      const group = element.querySelector("[role=group]");
      const cut = group !== null && group.scrollWidth > group.clientWidth;
      element.dataset["fit"] = cut ? "grid" : "line";
    };
    fit();
    let width = around.clientWidth;
    const watch = new ResizeObserver(() => {
      if (around.clientWidth === width) return;
      width = around.clientWidth;
      fit();
    });
    watch.observe(around);
    return () => watch.disconnect();
  }, [options]);
  return field;
}

export function Choice<T extends string>({
  label,
  value,
  options,
  onChange,
  hidden = false,
}: {
  label: string;
  value: T | null;
  options: readonly { id: T; label: string }[];
  onChange: (value: T) => void;
  /** The label stays only for screen readers. */
  hidden?: boolean;
}): ReactElement {
  const id = useId();
  const field = useFit(options.map((option) => option.label).join("|"));
  return (
    <div className={styles.field} data-wide ref={field}>
      <span className={hidden ? "sr-only" : styles.label} id={id}>
        {label}
      </span>
      <SegmentedControl
        aria-labelledby={id}
        onValueChange={(next) => {
          const found = options.find((option) => option.id === next);
          if (found) onChange(found.id);
        }}
        size="sm"
        value={value}
      >
        {options.map((option) => (
          <SegmentedControlItem key={option.id} value={option.id}>
            {option.label}
          </SegmentedControlItem>
        ))}
      </SegmentedControl>
    </div>
  );
}
