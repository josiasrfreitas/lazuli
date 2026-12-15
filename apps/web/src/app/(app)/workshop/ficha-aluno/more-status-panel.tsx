"use client";
import { useRef, useSyncExternalStore, type ReactElement } from "react";
import { ChevronRight } from "lucide-react";
import { InlineSkeleton, Popover, PopoverContent, PopoverTrigger } from "@lazuli/ui";
import { MORE_TRIGGER_ID, MoreTriggerContent, restingRailAnchor } from "./more-trigger";
import type { MoreProps } from "./rail";
import styles from "./ficha.module.css";

const NARROW = "(max-width: 639px)";
function subscribe(update: () => void): () => void {
  const query = globalThis.matchMedia(NARROW);
  query.addEventListener("change", update);
  return () => query.removeEventListener("change", update);
}

/** C: a wider panel that answers the common question before any dialog opens. */
export function MoreStatusPanel({
  options,
  open,
  onOpenChange,
  onChoose,
  railRef,
}: MoreProps): ReactElement {
  const chosen = useRef(false);
  const narrow = useSyncExternalStore(
    subscribe,
    () => globalThis.matchMedia(NARROW).matches,
    () => false,
  );
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger id={MORE_TRIGGER_ID} className={styles.moreTrigger}>
        <MoreTriggerContent />
      </PopoverTrigger>
      <PopoverContent
        aria-label="Mais opções do aluno"
        aria-labelledby={undefined}
        size="menu"
        side={narrow ? "bottom" : "left"}
        align={narrow ? "end" : "center"}
        sideOffset={6}
        collisionPadding={12}
        anchor={restingRailAnchor(railRef)}
        showArrow={false}
        finalFocus={() => {
          const toDialog = chosen.current;
          chosen.current = false;
          return !toDialog;
        }}
      >
        <div className={styles.panel}>
          {options.map(({ id, label, facts, icon: Icon }) => (
            <button
              key={id}
              type="button"
              className={styles.panelItem}
              onClick={() => {
                chosen.current = true;
                onOpenChange(false);
                onChoose(id);
              }}
            >
              <Icon aria-hidden="true" />
              <span className={styles.panelLabel}>{label}</span>
              <span className={styles.panelFacts}>
                {facts?.map((fact) => <span key={fact}>{fact}</span>) ?? (
                  <>
                    <InlineSkeleton className="h-3 w-40" />
                    <InlineSkeleton className="h-3 w-28" />
                  </>
                )}
              </span>
              <ChevronRight aria-hidden="true" className={styles.panelChevron} />
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}
