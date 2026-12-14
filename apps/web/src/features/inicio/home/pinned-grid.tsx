"use client";

import copyPt from "../../../i18n/pt";
import { formatMessage } from "../../../i18n/format-message";
import { Button } from "@lazuli/ui/components/button";
import {
  Sheet,
  SheetBackdrop,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetPortal,
  SheetTitle,
} from "@lazuli/ui/components/sheet";
import { cn } from "@lazuli/ui/lib/utils";
import { Check, ChartColumnBig, Plus } from "lucide-react";
import { useRef, useState, type ReactElement } from "react";

import motion from "../../catalog-blocks/motion.module.css";
import { PinnedCard, type PinContext } from "./pinned-card";
import type { PinnableView } from "./pinnable";
import {
  addPin,
  hasPin,
  MAX_PINS,
  movePin,
  removePin,
  resizePin,
  viewPinId,
  type HomePreferences,
  type Pin,
} from "./preferences";
import type { PreferencesHandle } from "./preferences-store";
import { useFlip } from "./use-flip";
import styles from "./home.module.css";

/*
 * The person's pinned charts (issue #365): a grid of two columns on a laptop and three on a wide
 * screen, where a `wide` pin takes two. The grid fills densely, so a narrow pin never leaves a hole
 * beside a wide one. In personalization mode each card shows its controls and the grid ends with
 * "Adicionar gráfico", which opens the catalog of views the person may pin. With nothing pinned the
 * grid is a short invitation, never an empty frame.
 */

/** The pins the page can draw: views the listing offers, and every answer pin. */
export function shownPins(pins: readonly Pin[], offered: readonly PinnableView[]): Pin[] {
  const ids = new Set(offered.map((view) => view.id));
  return pins.filter((pin) => pin.kind === "answer" || ids.has(pin.view));
}

function viewPin(view: PinnableView): Pin {
  return { id: viewPinId(view.id), kind: "view", view: view.id, size: "normal" };
}

export function AddSheet({
  open,
  onOpenChange,
  offered,
  preferences,
  update,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  offered: readonly PinnableView[];
  preferences: HomePreferences;
  update: PreferencesHandle["update"];
}): ReactElement {
  const modules = [...new Set(offered.map((view) => view.moduleLabel))];
  const full = preferences.pins.length >= MAX_PINS;
  return (
    <Sheet onOpenChange={onOpenChange} open={open}>
      <SheetPortal>
        <SheetBackdrop />
        <SheetContent closeLabel={copyPt.close} size="sm">
          <SheetHeader>
            <SheetTitle>{copyPt.inicioAddTitle}</SheetTitle>
            <SheetDescription>
              {formatMessage(copyPt.inicioAddDetail, preferences.pins.length, MAX_PINS)}
            </SheetDescription>
          </SheetHeader>
          <SheetBody>
            <div className="grid gap-5 py-3">
              {modules.map((module) => (
                <section className="grid gap-1" key={module}>
                  <h3 className={styles.addModule}>{module}</h3>
                  <ul className={cn(styles.addList, motion.stagger)}>
                    {offered
                      .filter((view) => view.moduleLabel === module)
                      .map((view) => {
                        const pinned = hasPin(preferences, viewPinId(view.id));
                        return (
                          <li key={view.id}>
                            <button
                              aria-pressed={pinned}
                              className={styles.addItem}
                              disabled={!pinned && full}
                              onClick={() =>
                                update((current) =>
                                  pinned
                                    ? removePin(current, viewPinId(view.id))
                                    : addPin(current, viewPin(view)),
                                )
                              }
                              type="button"
                            >
                              <span className={styles.addCheck} data-on={pinned}>
                                {pinned ? (
                                  <Check aria-hidden="true" className={motion.swap} />
                                ) : (
                                  <Plus aria-hidden="true" className={motion.swap} />
                                )}
                              </span>
                              <span className={styles.addText}>
                                <span className={styles.addTitle}>{view.title}</span>
                                <span className={styles.addCaption}>{view.caption}</span>
                              </span>
                            </button>
                          </li>
                        );
                      })}
                  </ul>
                </section>
              ))}
            </div>
          </SheetBody>
        </SheetContent>
      </SheetPortal>
    </Sheet>
  );
}

export function PinnedGrid({
  handle,
  offered,
  context,
  editing,
  columns = "auto",
  emptyHint,
}: {
  handle: PreferencesHandle;
  offered: readonly PinnableView[];
  context: PinContext;
  editing: boolean;
  /** `rail` stacks the cards in one column (a side rail); `auto` fills the width. */
  columns?: "auto" | "rail";
  emptyHint?: string;
}): ReactElement {
  const { preferences, update } = handle;
  const [adding, setAdding] = useState(false);
  const grid = useRef<HTMLDivElement>(null);
  const pins = shownPins(preferences.pins, offered);
  useFlip(grid, pins.map((pin) => `${pin.id}:${pin.size}`).join("|"));
  const sheet = (
    <AddSheet
      offered={offered}
      onOpenChange={setAdding}
      open={adding}
      preferences={preferences}
      update={update}
    />
  );
  if (pins.length === 0)
    return (
      <div className={cn(styles.pinsEmpty, motion.enter)}>
        <ChartColumnBig aria-hidden="true" className={styles.pinsEmptyIcon} />
        <div className="grid gap-1">
          <p className={styles.pinsEmptyTitle}>{copyPt.inicioPinsEmptyTitle}</p>
          <p className={styles.pinsEmptyText}>{emptyHint ?? copyPt.inicioPinsEmptyText}</p>
        </div>
        <Button onClick={() => setAdding(true)} size="sm" variant="secondary">
          <Plus aria-hidden="true" />
          {copyPt.inicioAddChart}
        </Button>
        {sheet}
      </div>
    );
  return (
    <>
      <div
        className={cn(styles.pins, columns === "rail" && styles.pinsRail, motion.stagger)}
        ref={grid}
      >
        {pins.map((pin, index) => (
          <PinnedCard
            context={context}
            editing={
              editing
                ? {
                    first: index === 0,
                    last: index === pins.length - 1,
                    onMove: (delta) => update((current) => movePin(current, pin.id, delta)),
                    onResize: () =>
                      update((current) =>
                        resizePin(current, pin.id, pin.size === "wide" ? "normal" : "wide"),
                      ),
                    onRemove: () => update((current) => removePin(current, pin.id)),
                  }
                : null
            }
            key={pin.id}
            pin={pin}
          />
        ))}
        {editing ? (
          <button
            className={cn(styles.addTile, motion.enter)}
            disabled={preferences.pins.length >= MAX_PINS}
            onClick={() => setAdding(true)}
            type="button"
          >
            <Plus aria-hidden="true" />
            {copyPt.inicioAddChart}
          </button>
        ) : null}
      </div>
      {sheet}
    </>
  );
}
