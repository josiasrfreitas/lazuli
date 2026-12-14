"use client";

import copyPt from "../../i18n/pt";
import { formatMessage } from "../../i18n/format-message";
import type { StaffRole } from "@lazuli/auth/roles";
import { Button } from "@lazuli/ui";
import { cn } from "@lazuli/ui/lib/utils";
import {
  ArrowLeft,
  ArrowRight,
  EyeOff,
  Plus,
  RotateCcw,
  StretchHorizontal,
  Columns2,
} from "lucide-react";
import { useEffect, useRef, useState, type ReactElement } from "react";

import motion from "../catalog-blocks/motion.module.css";
import { analyticsCardsFor, type CardSize } from "./card-catalog";
import type { CardPeriod } from "./card-props";
import styles from "./cards.module.css";
import {
  columnSpans,
  moveCard,
  placeCards,
  setSize,
  setVisible,
  storeLayout,
  type PlacedCard,
  type StoredLayout,
} from "./layout";
import type { AnalyticsModule } from "./modules";
import { AnalyticsCard } from "./registry";

/*
 * The cards of one module, above its detailed analysis, as the person arranged them. "Personalizar"
 * (in the page header) turns on a quiet edit mode: each card gets a small floating toolbar to move
 * it earlier or later, change its width and hide it; hidden cards wait in the bar above the grid
 * and come back with one click; "Restaurar padrão" forgets the arrangement. Everything works by
 * keyboard: the buttons keep focus after a move and a live region says where the card went.
 */

type Props = {
  module: AnalyticsModule;
  role: StaffRole;
  period: CardPeriod;
  layout: StoredLayout | undefined;
  editing: boolean;
  onLayout: (layout: StoredLayout) => void;
  onStopEditing: () => void;
};

function CardTools({
  entry,
  index,
  count,
  apply,
  focus,
}: {
  entry: PlacedCard;
  index: number;
  count: number;
  apply: (next: PlacedCard[] | ((placed: PlacedCard[]) => PlacedCard[]), message: string) => void;
  focus: (target: string) => void;
}): ReactElement {
  const { card } = entry;
  const other: CardSize = entry.size === "wide" ? "normal" : "wide";
  return (
    <div
      aria-label={formatMessage(copyPt.analyticsCardToolsFor, card.title)}
      className={cn(styles.cardTools, motion.fade)}
      role="toolbar"
    >
      <Button
        aria-label={formatMessage(copyPt.analyticsMoveEarlier, card.title)}
        data-tool={`${card.id}:earlier`}
        disabled={index === 0}
        onClick={() => {
          apply(
            (placed) => moveCard(placed, card.id, -1),
            formatMessage(copyPt.analyticsMovedTo, card.title, index, count),
          );
          focus(index - 1 === 0 ? `${card.id}:later` : `${card.id}:earlier`);
        }}
        size="icon-sm"
        variant="ghost"
      >
        <ArrowLeft aria-hidden="true" />
      </Button>
      <Button
        aria-label={formatMessage(copyPt.analyticsMoveLater, card.title)}
        data-tool={`${card.id}:later`}
        disabled={index === count - 1}
        onClick={() => {
          apply(
            (placed) => moveCard(placed, card.id, 1),
            formatMessage(copyPt.analyticsMovedTo, card.title, index + 2, count),
          );
          focus(index + 2 === count ? `${card.id}:earlier` : `${card.id}:later`);
        }}
        size="icon-sm"
        variant="ghost"
      >
        <ArrowRight aria-hidden="true" />
      </Button>
      {card.sizes.length > 1 && (
        <Button
          aria-label={formatMessage(
            other === "wide" ? copyPt.analyticsMakeWide : copyPt.analyticsMakeNormal,
            card.title,
          )}
          data-tool={`${card.id}:size`}
          onClick={() => {
            apply(
              (placed) => setSize(placed, card.id, other),
              formatMessage(
                other === "wide" ? copyPt.analyticsMadeWide : copyPt.analyticsMadeNormal,
                card.title,
              ),
            );
            focus(`${card.id}:size`);
          }}
          size="icon-sm"
          title={other === "wide" ? copyPt.analyticsWide : copyPt.analyticsNormalWidth}
          variant="ghost"
        >
          {other === "wide" ? (
            <StretchHorizontal aria-hidden="true" />
          ) : (
            <Columns2 aria-hidden="true" />
          )}
        </Button>
      )}
      <Button
        aria-label={formatMessage(copyPt.analyticsHideCard, card.title)}
        onClick={() => {
          apply(
            (placed) => setVisible(placed, card.id, false),
            formatMessage(copyPt.analyticsHidden, card.title),
          );
          focus(`show:${card.id}`);
        }}
        size="icon-sm"
        title={copyPt.analyticsHide}
        variant="ghost"
      >
        <EyeOff aria-hidden="true" />
      </Button>
    </div>
  );
}

function EditBar({
  module,
  hidden,
  apply,
  focus,
  reset,
  done,
}: {
  module: AnalyticsModule;
  hidden: PlacedCard[];
  apply: (next: (placed: PlacedCard[]) => PlacedCard[], message: string) => void;
  focus: (target: string) => void;
  reset: () => void;
  done: () => void;
}): ReactElement {
  return (
    <div className={cn(styles.editBar, motion.enter)} data-module={module}>
      <p>
        <strong>{copyPt.analyticsCustomizeTitle}</strong> {copyPt.analyticsCustomizeHint}
      </p>
      {hidden.length > 0 && (
        <div aria-label={copyPt.analyticsHiddenCards} className={styles.hiddenCards} role="group">
          {hidden.map(({ card }) => (
            <Button
              data-tool={`show:${card.id}`}
              key={card.id}
              onClick={() => {
                apply(
                  (placed) => setVisible(placed, card.id, true),
                  formatMessage(copyPt.analyticsShown, card.title),
                );
                focus(`${card.id}:earlier`);
              }}
              size="sm"
              title={card.description}
              variant="secondary"
            >
              <Plus aria-hidden="true" />
              {card.title}
            </Button>
          ))}
        </div>
      )}
      <div className={styles.editEnd}>
        <Button onClick={reset} size="sm" variant="ghost">
          <RotateCcw aria-hidden="true" />
          {copyPt.analyticsRestoreDefault}
        </Button>
        <Button onClick={done} size="sm" variant="secondary">
          {copyPt.analyticsDoneCustomizing}
        </Button>
      </div>
    </div>
  );
}

export function CardBoard({
  module,
  role,
  period,
  layout,
  editing,
  onLayout,
  onStopEditing,
}: Props): ReactElement | null {
  const cards = analyticsCardsFor(role, module);
  const placed = placeCards(cards, layout);
  const visible = placed.filter((entry) => entry.visible);
  const hidden = placed.filter((entry) => !entry.visible);
  const spans = columnSpans(visible);
  const [announcement, setAnnouncement] = useState("");
  const [focusTarget, setFocusTarget] = useState<string | null>(null);
  const root = useRef<HTMLElement>(null);

  useEffect(() => {
    if (focusTarget === null) return;
    const target = root.current?.querySelector<HTMLElement>(`[data-tool="${focusTarget}"]`);
    // A hidden target (the last card hidden, the last hidden card shown) falls back to the bar.
    (target && !target.hasAttribute("disabled") ? target : root.current)?.focus();
    setFocusTarget(null);
  });

  if (cards.length === 0) return null;

  function apply(
    next: PlacedCard[] | ((current: PlacedCard[]) => PlacedCard[]),
    message: string,
  ): void {
    const result = typeof next === "function" ? next(placed) : next;
    onLayout(storeLayout(result));
    setAnnouncement(message);
  }

  return (
    <section
      aria-label={copyPt.analyticsCardsOfModule}
      className={styles.board}
      ref={root}
      tabIndex={-1}
    >
      {editing && (
        <EditBar
          apply={apply}
          done={onStopEditing}
          focus={setFocusTarget}
          hidden={hidden}
          module={module}
          reset={() => {
            onLayout(storeLayout(placeCards(cards, undefined)));
            setAnnouncement(copyPt.analyticsRestored);
          }}
        />
      )}
      {visible.length === 0 && !editing ? (
        <p className={styles.boardEmpty}>
          {copyPt.analyticsAllCardsHidden}
          <Button
            onClick={() => onLayout(storeLayout(placeCards(cards, undefined)))}
            size="sm"
            variant="ghost"
          >
            <RotateCcw aria-hidden="true" />
            {copyPt.analyticsRestoreDefault}
          </Button>
        </p>
      ) : (
        <div className={cn(styles.grid, motion.stagger)}>
          {visible.map((entry, index) => (
            <div
              className={styles.slot}
              data-editing={editing}
              data-span={spans.get(entry.card.id) ?? 1}
              key={entry.card.id}
            >
              {editing && (
                <CardTools
                  apply={apply}
                  count={visible.length}
                  entry={entry}
                  focus={setFocusTarget}
                  index={index}
                />
              )}
              <AnalyticsCard id={entry.card.id} period={period} size={entry.size} />
            </div>
          ))}
        </div>
      )}
      <p aria-live="polite" className={styles.srOnly}>
        {announcement}
      </p>
    </section>
  );
}
