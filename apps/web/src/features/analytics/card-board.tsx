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
import { useEffect, useRef, useState, type ReactElement, type RefObject } from "react";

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

type Apply = (next: (placed: PlacedCard[]) => PlacedCard[], message: string) => void;

type ToolProps = {
  entry: PlacedCard;
  index: number;
  count: number;
  apply: Apply;
  focus: (target: string) => void;
};

/** Earlier and later; after a move the focus stays on a button that can still act. */
function MoveTools({ entry: { card }, index, count, apply, focus }: ToolProps): ReactElement {
  return (
    <>
      <Button
        aria-label={formatMessage(copyPt.analyticsMoveEarlier, card.title)}
        data-tool={`${card.id}:earlier`}
        disabled={index === 0}
        onClick={() => {
          apply(
            (placed) => moveCard(placed, { id: card.id, step: -1 }),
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
            (placed) => moveCard(placed, { id: card.id, step: 1 }),
            formatMessage(copyPt.analyticsMovedTo, card.title, index + 2, count),
          );
          focus(index + 2 === count ? `${card.id}:earlier` : `${card.id}:later`);
        }}
        size="icon-sm"
        variant="ghost"
      >
        <ArrowRight aria-hidden="true" />
      </Button>
    </>
  );
}

function SizeTool({ entry, apply, focus }: ToolProps): ReactElement | null {
  const { card } = entry;
  if (card.sizes.length < 2) return null;
  const wide = entry.size !== "wide";
  const other: CardSize = wide ? "wide" : "normal";
  return (
    <Button
      aria-label={formatMessage(
        wide ? copyPt.analyticsMakeWide : copyPt.analyticsMakeNormal,
        card.title,
      )}
      data-tool={`${card.id}:size`}
      onClick={() => {
        apply(
          (placed) => setSize(placed, { id: card.id, size: other }),
          formatMessage(wide ? copyPt.analyticsMadeWide : copyPt.analyticsMadeNormal, card.title),
        );
        focus(`${card.id}:size`);
      }}
      size="icon-sm"
      title={wide ? copyPt.analyticsWide : copyPt.analyticsNormalWidth}
      variant="ghost"
    >
      {wide ? <StretchHorizontal aria-hidden="true" /> : <Columns2 aria-hidden="true" />}
    </Button>
  );
}

function CardTools(props: ToolProps): ReactElement {
  const { card } = props.entry;
  return (
    <div
      aria-label={formatMessage(copyPt.analyticsCardToolsFor, card.title)}
      className={cn(styles.cardTools, motion.fade)}
      role="toolbar"
    >
      <MoveTools {...props} />
      <SizeTool {...props} />
      <Button
        aria-label={formatMessage(copyPt.analyticsHideCard, card.title)}
        onClick={() => {
          props.apply(
            (placed) => setVisible(placed, { id: card.id, visible: false }),
            formatMessage(copyPt.analyticsHidden, card.title),
          );
          props.focus(`show:${card.id}`);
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
}: {
  module: AnalyticsModule;
  hidden: PlacedCard[];
  apply: Apply;
  focus: (target: string) => void;
  reset: () => void;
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
                  (placed) => setVisible(placed, { id: card.id, visible: true }),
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
      </div>
    </div>
  );
}

/** The visible cards in the person's order, each with its toolbar while editing. */
function Grid({
  visible,
  period,
  editing,
  apply,
  focus,
}: {
  visible: PlacedCard[];
  period: CardPeriod;
  editing: boolean;
  apply: Apply;
  focus: (target: string) => void;
}): ReactElement {
  const spans = columnSpans(visible);
  return (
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
              focus={focus}
              index={index}
            />
          )}
          <AnalyticsCard id={entry.card.id} period={period} size={entry.size} />
        </div>
      ))}
    </div>
  );
}

/** Moves the focus, after a change re-renders the toolbars, to the button named `target`. */
function useFocusTarget(root: RefObject<HTMLElement | null>): (target: string) => void {
  const [focusTarget, setFocusTarget] = useState<string | null>(null);
  useEffect(() => {
    if (focusTarget === null) return;
    const target = root.current?.querySelector<HTMLElement>(`[data-tool="${focusTarget}"]`);
    // A hidden target (the last card hidden, the last hidden card shown) falls back to the board.
    (target && !target.hasAttribute("disabled") ? target : root.current)?.focus();
    setFocusTarget(null);
  });
  return setFocusTarget;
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
  const [announcement, setAnnouncement] = useState("");
  const root = useRef<HTMLElement>(null);
  const setFocusTarget = useFocusTarget(root);

  if (cards.length === 0) return null;

  const apply: Apply = (next, message) => {
    onLayout(storeLayout(next(placed)));
    setAnnouncement(message);
  };
  const restore = (): void => onLayout(storeLayout(placeCards(cards)));

  return (
    <section
      aria-label={copyPt.analyticsCardsOfModule}
      className={styles.board}
      onKeyDown={(event) => {
        // Esc leaves the edit mode, as it closes any other transient mode.
        if (editing && event.key === "Escape") onStopEditing();
      }}
      ref={root}
      tabIndex={-1}
    >
      {editing && (
        <EditBar
          apply={apply}
          focus={setFocusTarget}
          hidden={hidden}
          module={module}
          reset={() => {
            restore();
            setAnnouncement(copyPt.analyticsRestored);
          }}
        />
      )}
      {visible.length === 0 && !editing ? (
        <p className={styles.boardEmpty}>
          {copyPt.analyticsAllCardsHidden}
          <Button onClick={restore} size="sm" variant="ghost">
            <RotateCcw aria-hidden="true" />
            {copyPt.analyticsRestoreDefault}
          </Button>
        </p>
      ) : (
        <Grid
          apply={apply}
          editing={editing}
          focus={setFocusTarget}
          period={period}
          visible={visible}
        />
      )}
      <p aria-live="polite" className={styles.srOnly}>
        {announcement}
      </p>
    </section>
  );
}
