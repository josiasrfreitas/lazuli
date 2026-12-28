"use client";
import {
  useEffect,
  useRef,
  useState,
  type DragEvent,
  type PointerEvent,
  type ReactElement,
} from "react";
import { GripVertical } from "lucide-react";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import type { Move } from "./sheet-state";
import styles from "./sheet-rows.module.css";

type RowDrag = {
  "data-place": number;
  "data-row": string;
  "data-held": true | undefined;
  "data-over": true | undefined;
  onDragOver: (event: DragEvent) => void;
  onDrop: (event: DragEvent) => void;
};
export type Drag = {
  row: (id: string, index: number) => RowDrag;
  grip: (line: { id: string; index: number; name: string }) => ReactElement;
};

/** Where the line is held in the picture of it that follows the pointer. */
const GHOST_X = 12;
const GHOST_Y = 16;
/** The line under a finger, as a touch has no drag of its own. */
const under = ({ clientX, clientY }: PointerEvent): HTMLElement | null =>
  document.elementFromPoint(clientX, clientY)?.closest<HTMLElement>("tr[data-place]") ?? null;

type Handles = {
  keep: (id: string, button: HTMLButtonElement | null) => void;
  /** The line went one step by the arrows, so its handle keeps the focus. */
  step: (id: string) => void;
};
function useHandles(): Handles {
  const handles = useRef(new Map<string, HTMLButtonElement>());
  const stepped = useRef<string | null>(null);
  useEffect(() => {
    // Moving the line in the page takes the focus away from its handle.
    if (stepped.current) handles.current.get(stepped.current)?.focus();
    stepped.current = null;
  });
  return {
    keep: (id, button) => {
      if (button) handles.current.set(id, button);
      else handles.current.delete(id);
    },
    step: (id) => {
      stepped.current = id;
    },
  };
}

/** Another place in the list, by the pointer or by the arrows on the same handle. */
export function useDrag(onMove: (move: Move) => void): Drag {
  const [held, setHeld] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const handles = useHandles();
  const release = (): void => {
    setHeld(null);
    setOver(null);
  };
  return {
    row: (id, index) => ({
      "data-place": index,
      "data-row": id,
      "data-held": held === id || undefined,
      "data-over": (over === id && held !== id) || undefined,
      onDragOver: (event) => {
        if (!held) return;
        event.preventDefault();
        setOver(id);
      },
      onDrop: (event) => {
        event.preventDefault();
        if (held) onMove({ id: held, to: index });
        release();
      },
    }),
    grip: ({ id, index, name }) => (
      <button
        aria-label={formatMessage(copyPt.ledgerMoveRow, name)}
        className={styles.grip}
        draggable
        onDragEnd={release}
        onDragStart={(event) => {
          event.dataTransfer.effectAllowed = "move";
          event.dataTransfer.setData("text/plain", id);
          const line = event.currentTarget.closest("tr");
          if (line) event.dataTransfer.setDragImage(line, GHOST_X, GHOST_Y);
          setHeld(id);
        }}
        onPointerCancel={release}
        onPointerDown={(event) => {
          if (event.pointerType !== "touch") return;
          event.currentTarget.setPointerCapture(event.pointerId);
          setHeld(id);
        }}
        onPointerMove={(event) => {
          if (event.pointerType === "touch" && held === id)
            setOver(under(event)?.dataset["row"] ?? null);
        }}
        onPointerUp={(event) => {
          if (event.pointerType !== "touch" || held !== id) return;
          const line = under(event);
          const same = line?.closest("table") === event.currentTarget.closest("table");
          if (line && same) onMove({ id, to: Number(line.dataset["place"]) });
          release();
        }}
        onKeyDown={(event) => {
          const step = { ArrowUp: -1, ArrowDown: 1 }[event.key];
          if (!step) return;
          event.preventDefault();
          handles.step(id);
          onMove({ id, to: index + step });
        }}
        ref={(button) => handles.keep(id, button)}
        type="button"
      >
        <GripVertical aria-hidden="true" />
      </button>
    ),
  };
}
