"use client";

import { useCallback, useEffect, useRef, useState, type ReactElement, type RefObject } from "react";
import { CircleHelp } from "lucide-react";
import { Button, Popover, PopoverContent, PopoverDescription, PopoverTitle } from "@lazuli/ui";
import { useGuidance, useGuideRequest } from "./memory";
import { GUIDE_ATTRIBUTE, nearestPresentStep, stepPosition, type TourDefinition } from "./model";
import styles from "./guidance.module.css";

const REQUEST_RETRY_MS = 250;
const REQUEST_ATTEMPTS = 12;
const PRIMARY_ACTION = "data-tour-primary";

function findAnchor(anchor: string): HTMLElement | null {
  const element = document.querySelector<HTMLElement>(
    `[${GUIDE_ATTRIBUTE}="${CSS.escape(anchor)}"]`,
  );
  return element && element.getClientRects().length > 0 ? element : null;
}

const anchorPresent = (anchor: string): boolean => findAnchor(anchor) !== null;

/**
 * "Como funciona" entry for one tour. The tour never starts by itself: only this
 * button or a `?guia=<id>` link (the command palette) opens it. A dot marks tours
 * this user has never opened.
 */
export function TourButton({ tour }: { tour: TourDefinition }): ReactElement {
  const guidance = useGuidance();
  const trigger = useRef<HTMLButtonElement>(null);
  const [index, setIndex] = useState<number | null>(null);
  const start = useCallback((): boolean => {
    const first = nearestPresentStep(tour.steps, {
      from: 0,
      direction: 1,
      isPresent: anchorPresent,
    });
    if (first === null) return false;
    guidance.markTourSeen(tour.id);
    setIndex(first);
    return true;
  }, [guidance, tour.id, tour.steps]);
  useRequestedStart(tour.id, start);
  const unseen = guidance.loaded && !guidance.memory.seenTours.includes(tour.id);
  return (
    <>
      <Button
        ref={trigger}
        variant="ghost"
        size="sm"
        aria-haspopup="dialog"
        onClick={() => {
          start();
        }}
      >
        <CircleHelp aria-hidden="true" />
        Como funciona
        {unseen && (
          <>
            <span className={styles.unseen} aria-hidden="true" />
            <span className="sr-only"> (novo)</span>
          </>
        )}
      </Button>
      {index !== null && (
        <TourStepPopover
          key={index}
          tour={tour}
          index={index}
          returnFocus={trigger}
          onMove={setIndex}
          onClose={() => setIndex(null)}
        />
      )}
    </>
  );
}

/** A page opened from the command palette may still be loading its anchors. */
function useRequestedStart(tourId: string, start: () => boolean): void {
  const { requested, consume } = useGuideRequest(tourId);
  const [waiting, setWaiting] = useState(false);
  useEffect(() => {
    if (!requested) return;
    setWaiting(true);
    consume();
  }, [consume, requested]);
  useEffect(() => {
    if (!waiting) return;
    let attempts = 0;
    const timer = globalThis.setInterval(() => {
      attempts += 1;
      if (start() || attempts >= REQUEST_ATTEMPTS) {
        globalThis.clearInterval(timer);
        setWaiting(false);
      }
    }, REQUEST_RETRY_MS);
    return () => globalThis.clearInterval(timer);
  }, [start, waiting]);
}

function useHighlightedAnchor(anchor: HTMLElement | null): void {
  useEffect(() => {
    const activeClass = styles.activeAnchor;
    if (!anchor || !activeClass) return;
    const reduced = globalThis.matchMedia("(prefers-reduced-motion: reduce)").matches;
    anchor.classList.add(activeClass);
    anchor.scrollIntoView({ block: "nearest", behavior: reduced ? "auto" : "smooth" });
    return () => anchor.classList.remove(activeClass);
  }, [anchor]);
}

function TourStepPopover({
  tour,
  index,
  returnFocus,
  onMove,
  onClose,
}: {
  tour: TourDefinition;
  index: number;
  returnFocus: RefObject<HTMLButtonElement | null>;
  onMove: (index: number) => void;
  onClose: () => void;
}): ReactElement | null {
  const step = tour.steps[index];
  const [anchor] = useState(() => (step ? findAnchor(step.anchor) : null));
  useHighlightedAnchor(anchor);
  useEffect(() => {
    // The anchor left the screen between steps: end quietly instead of pointing at nothing.
    if (!anchor) onClose();
  }, [anchor, onClose]);
  if (!step || !anchor) return null;
  const previous = nearestPresentStep(tour.steps, {
    from: index - 1,
    direction: -1,
    isPresent: anchorPresent,
  });
  const next = nearestPresentStep(tour.steps, {
    from: index + 1,
    direction: 1,
    isPresent: anchorPresent,
  });
  const position = stepPosition(tour.steps, { index, isPresent: anchorPresent });
  return (
    <Popover
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <PopoverContent
        anchor={anchor}
        side="bottom"
        align="start"
        size="md"
        aria-label={`Como funciona: ${tour.title}`}
        initialFocus={() =>
          document.querySelector<HTMLElement>(`[${PRIMARY_ACTION}="${tour.id}"]`) ?? true
        }
        finalFocus={returnFocus}
      >
        <div className="grid gap-2">
          <p className="text-caption text-muted-foreground">
            {position.current} de {position.total}
          </p>
          <PopoverTitle>{step.title}</PopoverTitle>
          <PopoverDescription>{step.body}</PopoverDescription>
          <TourStepActions
            tourId={tour.id}
            previous={previous}
            next={next}
            onMove={onMove}
            onClose={onClose}
          />
        </div>
      </PopoverContent>
    </Popover>
  );
}

function TourStepActions({
  tourId,
  previous,
  next,
  onMove,
  onClose,
}: {
  tourId: string;
  previous: number | null;
  next: number | null;
  onMove: (index: number) => void;
  onClose: () => void;
}): ReactElement {
  return (
    <div className="mt-1 flex items-center justify-between gap-2">
      <Button variant="text" size="inline" onClick={onClose}>
        {next === null ? "Fechar" : "Agora não"}
      </Button>
      <div className="flex items-center gap-2">
        {previous !== null && (
          <Button variant="ghost" size="sm" onClick={() => onMove(previous)}>
            Voltar
          </Button>
        )}
        <Button
          size="sm"
          data-tour-primary={tourId}
          onClick={() => (next === null ? onClose() : onMove(next))}
        >
          {next === null ? "Concluir" : "Próximo"}
        </Button>
      </div>
    </div>
  );
}
