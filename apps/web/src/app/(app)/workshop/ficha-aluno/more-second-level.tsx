"use client";
import { useEffect, useId, useRef, type ReactElement } from "react";
import { MORE_TRIGGER_ID, MoreTriggerContent } from "./more-trigger";
import type { MoreProps } from "./rail";
import styles from "./ficha.module.css";

/** B: the rail itself grows a second column; a disclosure, opened only on purpose. */
export function MoreSecondLevel({
  options,
  open,
  onOpenChange,
  onChoose,
  railRef,
}: MoreProps): ReactElement {
  const paneId = useId();
  const pane = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    function outside(event: Event): void {
      if (event.target instanceof Node && !railRef.current?.contains(event.target))
        onOpenChange(false);
    }
    function escape(event: KeyboardEvent): void {
      if (event.key !== "Escape") return;
      event.preventDefault();
      onOpenChange(false);
      document.querySelector<HTMLElement>(`#${MORE_TRIGGER_ID}`)?.focus();
    }
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open, onOpenChange, railRef]);
  return (
    <>
      <button
        type="button"
        id={MORE_TRIGGER_ID}
        className={styles.moreTrigger}
        aria-expanded={open}
        aria-controls={paneId}
        onClick={() => onOpenChange(!open)}
        onKeyDown={(event) => {
          if (event.key !== "ArrowLeft") return;
          event.preventDefault();
          onOpenChange(true);
          requestAnimationFrame(() => pane.current?.querySelector("button")?.focus());
        }}
      >
        <MoreTriggerContent />
      </button>
      <div
        ref={pane}
        id={paneId}
        role="group"
        aria-label="Mais opções"
        className={styles.level}
        data-open={open || undefined}
        inert={!open}
      >
        {options.map(({ id, label, description, icon: Icon }) => (
          <button
            key={id}
            type="button"
            className={styles.levelItem}
            onClick={() => {
              onOpenChange(false);
              onChoose(id);
            }}
          >
            <Icon aria-hidden="true" />
            <span>{label}</span>
            <small>{description}</small>
          </button>
        ))}
      </div>
    </>
  );
}
