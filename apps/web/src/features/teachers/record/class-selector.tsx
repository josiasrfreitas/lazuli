"use client";
import {
  useEffect,
  useRef,
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
  type RefObject,
} from "react";
import { ChevronLeft, ChevronRight, ClipboardX, HeartPulse } from "lucide-react";
import { Button, InlineSkeleton } from "@lazuli/ui";
import { cn } from "@lazuli/ui/lib/utils";
import motion from "~/features/catalog-blocks/motion.module.css";
import { prefersReducedMotion } from "~/features/catalog-blocks/use-motion";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { classAlerts, unconfirmedText, type ClassView } from "./class-model";
import { percent, whole } from "./format";
import { ClassIdentity, Reading } from "./reading";
import { useOverflow } from "./use-overflow";
import styles from "./class-selector.module.css";

/** How much of the strip one press of its arrows moves; the rest keeps the reader's place. */
const PAGE_SHARE = 0.8;
const LOADING_BOXES = ["first", "second", "third", "fourth"];

/** Every class side by side, with the same numbers in the same place. */
export function ClassSelector({
  views,
  chosen,
  onChoose,
}: {
  views: ClassView[];
  chosen: ClassView;
  onChoose: (id: string) => void;
}): ReactElement {
  const strip = useRef<HTMLElement>(null);
  const hidden = useOverflow(strip, "x");
  useChosenInSight(strip, chosen.row.id);
  const move = (event: KeyboardEvent): void => {
    const step = stepOf(event.key);
    if (step === 0) return;
    event.preventDefault();
    const next = views[(views.indexOf(chosen) + step + views.length) % views.length];
    if (!next) return;
    onChoose(next.row.id);
    boxOf(strip.current, next.row.id)?.focus({ preventScroll: true });
  };
  const turn = (direction: 1 | -1): void =>
    strip.current?.scrollBy({
      left: direction * strip.current.clientWidth * PAGE_SHARE,
      behavior: prefersReducedMotion() ? "auto" : "smooth",
    });
  return (
    <div className={styles.selector}>
      <nav
        ref={strip}
        className={cn(styles.strip, motion.stagger)}
        aria-label={copyPt.chooseClass}
        data-before={hidden.before || undefined}
        data-after={hidden.after || undefined}
        onKeyDown={move}
      >
        {views.map((view) => (
          <ClassBox
            key={view.row.id}
            view={view}
            selected={view === chosen}
            onSelect={() => onChoose(view.row.id)}
          />
        ))}
      </nav>
      {hidden.before && (
        <Turn side="before" label={copyPt.showPreviousClasses} onTurn={() => turn(-1)}>
          <ChevronLeft aria-hidden="true" />
        </Turn>
      )}
      {hidden.after && (
        <Turn side="after" label={copyPt.showMoreClasses} onTurn={() => turn(1)}>
          <ChevronRight aria-hidden="true" />
        </Turn>
      )}
    </div>
  );
}

function stepOf(key: string): number {
  if (key === "ArrowRight") return 1;
  return key === "ArrowLeft" ? -1 : 0;
}

const boxOf = (strip: HTMLElement | null, id: string): HTMLElement | null =>
  strip?.querySelector<HTMLElement>(`[data-class="${CSS.escape(id)}"]`) ?? null;

/** Moves only the strip, never the page: at once on arrival, gliding from then on. */
function useChosenInSight(strip: RefObject<HTMLElement | null>, id: string): void {
  const arrived = useRef(false);
  useEffect(() => {
    const list = strip.current;
    const box = boxOf(list, id);
    if (!list || !box) return;
    list.scrollTo({
      left: box.offsetLeft - (list.clientWidth - box.offsetWidth) / 2,
      behavior: arrived.current && !prefersReducedMotion() ? "smooth" : "auto",
    });
    arrived.current = true;
  }, [strip, id]);
}

/** Keyboard users already reach every box with the arrow keys, so these stay out of the order. */
function Turn({
  side,
  label,
  onTurn,
  children,
}: {
  side: "before" | "after";
  label: string;
  onTurn: () => void;
  children: ReactNode;
}): ReactElement {
  return (
    <span className={cn(styles.turn, motion.fade)} data-side={side}>
      <Button size="icon-sm" variant="secondary" aria-label={label} tabIndex={-1} onClick={onTurn}>
        {children}
      </Button>
    </span>
  );
}

function ClassBox({
  view,
  selected,
  onSelect,
}: {
  view: ClassView;
  selected: boolean;
  onSelect: () => void;
}): ReactElement {
  const { row } = view;
  const alerts = classAlerts(row);
  return (
    <button
      type="button"
      className={styles.box}
      data-class={row.id}
      aria-current={selected ? "true" : undefined}
      tabIndex={selected ? 0 : -1}
      onClick={onSelect}
    >
      <ClassIdentity row={row} />
      <Waiting view={view} />
      <span className={styles.numbers}>
        <span>
          {copyPt.averageScore}
          <Reading value={row.score} format={whole} alert={alerts.score} />
        </span>
        <span>
          {copyPt.attendance3}
          <Reading value={row.presence.average} format={percent} alert={alerts.presence} />
        </span>
      </span>
    </button>
  );
}

function Waiting({ view: { unconfirmed, toFollowUp } }: { view: ClassView }): ReactElement {
  const calls = unconfirmedText(unconfirmed);
  const people = formatMessage(copyPt.formatToFollowUp, toFollowUp);
  return (
    <span className={styles.waiting}>
      {unconfirmed > 0 && (
        <span data-tone="warning" title={calls}>
          <ClipboardX aria-hidden="true" />
          <span aria-hidden="true">{unconfirmed}</span>
          <span className="sr-only">{calls}</span>
        </span>
      )}
      {toFollowUp > 0 && (
        <span title={people}>
          <HeartPulse aria-hidden="true" />
          <span aria-hidden="true">{toFollowUp}</span>
          <span className="sr-only">{people}</span>
        </span>
      )}
      {unconfirmed + toFollowUp === 0 && copyPt.upToDate}
    </span>
  );
}

/** The same box, line by line. */
export function ClassSelectorLoading(): ReactElement {
  return (
    <div className={styles.selector}>
      <div className={styles.strip}>
        {LOADING_BOXES.map((key) => (
          <div key={key} className={styles.box}>
            <span>
              <InlineSkeleton className="w-24" />
              <small>
                <InlineSkeleton className="w-40" />
              </small>
            </span>
            <span className={styles.numbers}>
              <InlineSkeleton className="w-16" />
              <InlineSkeleton className="w-16" />
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
