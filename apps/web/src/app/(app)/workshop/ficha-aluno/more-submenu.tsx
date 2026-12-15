"use client";
import { useEffect, useRef, type ReactElement } from "react";
import { Popover, PopoverContent, PopoverTrigger } from "@lazuli/ui";
import { moveInMenu } from "./menu-keys";
import { MORE_TRIGGER_ID, MoreTriggerContent, restingRailAnchor } from "./more-trigger";
import type { MoreProps } from "./rail";
import styles from "./ficha.module.css";

const OPEN_DELAY_MS = 120;
const CLOSE_DELAY_MS = 320;

/** A: a short floating menu that follows hover intent, click, arrows and touch. */
export function MoreSubmenu({
  options,
  open,
  onOpenChange,
  onChoose,
  railRef,
}: MoreProps): ReactElement {
  const chosen = useRef(false);
  const pinned = useRef(false);
  const leaving = useRef<ReturnType<typeof setTimeout>>(undefined);
  const stay = (): void => clearTimeout(leaving.current);
  useEffect(() => () => clearTimeout(leaving.current), []);
  return (
    <Popover
      open={open}
      onOpenChange={(next, { reason }) => {
        stay();
        if (reason === "trigger-press") {
          // A click after hover pins what hover opened; only a second click closes it.
          const close = pinned.current && open;
          pinned.current = !close;
          onOpenChange(!close);
          return;
        }
        if (reason === "trigger-hover" && !next) {
          if (pinned.current) return;
          // Cutting the corner towards the last item leaves both surfaces for a moment.
          leaving.current = setTimeout(() => onOpenChange(false), CLOSE_DELAY_MS);
          return;
        }
        if (!next) pinned.current = false;
        onOpenChange(next);
      }}
    >
      <PopoverTrigger
        id={MORE_TRIGGER_ID}
        aria-haspopup="menu"
        className={styles.moreTrigger}
        openOnHover
        delay={OPEN_DELAY_MS}
        onPointerEnter={stay}
        onKeyDown={(event) => {
          if (event.key !== "ArrowLeft" && event.key !== "ArrowDown") return;
          event.preventDefault();
          event.currentTarget.click();
        }}
      >
        <MoreTriggerContent />
      </PopoverTrigger>
      <PopoverContent
        role="menu"
        aria-label="Mais opções"
        aria-labelledby={undefined}
        size="menu"
        side="left"
        align="start"
        alignOffset={-6}
        sideOffset={6}
        collisionPadding={12}
        anchor={restingRailAnchor(railRef)}
        showArrow={false}
        onPointerEnter={stay}
        initialFocus={(openType) =>
          openType === "keyboard"
            ? document.querySelector<HTMLElement>(`.${styles.menuItem}[role="menuitem"]`)
            : true
        }
        finalFocus={() => {
          const toDialog = chosen.current;
          chosen.current = false;
          return !toDialog;
        }}
        onKeyDown={(event) => {
          if (event.key === "ArrowRight") {
            pinned.current = false;
            onOpenChange(false);
          } else moveInMenu(event);
        }}
      >
        <div className={styles.menu}>
          {options.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              role="menuitem"
              tabIndex={-1}
              className={styles.menuItem}
              onPointerMove={(event) => {
                if (event.pointerType === "mouse")
                  event.currentTarget.focus({ preventScroll: true });
              }}
              onClick={() => {
                chosen.current = true;
                pinned.current = false;
                onOpenChange(false);
                onChoose(id);
              }}
            >
              <Icon aria-hidden="true" /> {label}
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}
