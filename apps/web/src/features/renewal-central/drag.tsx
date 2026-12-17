"use client";

import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactElement,
  type RefObject,
} from "react";
import { createPortal, flushSync } from "react-dom";

import { cn } from "@lazuli/ui";

import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import { useDecide } from "./commands";
import { at, type Places } from "./drag-dom";
import { DROP } from "./drag-marks";
import { DragSession, type Context, type Flight } from "./drag-session";
import { roomSchedule, roomTitle, seatKind, type Board, type Person } from "./model";
import { SeatFace } from "./seat";

const FACES = 3;
const FAR = -100;
const TRAY_ROOM = 160;
const GAP = "16px";
const STACK = ["z-3", "z-2", "z-1"] as const;

/** Placed from the measures of the moment; the page draws no inline style. */
function Tray({ title, rooms, box }: Places): ReactElement {
  const self = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const node = self.current;
    if (!node) return;
    const below = box.top > globalThis.innerHeight - TRAY_ROOM;
    Object.assign(
      node.style,
      below
        ? { left: `${box.left}px`, right: GAP, bottom: GAP }
        : { left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px` },
    );
  }, [box]);
  return (
    <section
      ref={self}
      className="lz-arrive fixed z-40 grid content-start gap-2 rounded-lg bg-card p-4 shadow-lg"
      data-tray
    >
      {rooms.length === 0 ? (
        <p className="text-control text-muted-foreground" role="status">
          {copyPt.renewalNoOtherRoom}
        </p>
      ) : (
        <h2 className="text-h3 font-semibold">{title}</h2>
      )}
      {rooms.map((room) => (
        <p
          key={room.id}
          className={cn(
            "flex h-14 items-center justify-between rounded-md bg-background px-3 text-control",
            DROP,
          )}
          data-drop={room.id}
        >
          {roomSchedule(room)}
          <span className="text-caption tabular-nums text-muted-foreground">
            {room.taken}/{room.capacity}
          </span>
        </p>
      ))}
    </section>
  );
}

function Ghost({
  people,
  ghost,
}: {
  people: Person[];
  ghost: RefObject<HTMLDivElement | null>;
}): ReactElement {
  return (
    <div
      ref={ghost}
      aria-hidden="true"
      className="pointer-events-none fixed top-0 left-0 z-50 flex size-10 items-center"
      data-ghost
    >
      {people.slice(0, FACES).map((person, index) => (
        <span
          key={person.id}
          className={cn(
            "shrink-0 scale-125 rounded-full shadow-lg ring-2 ring-card",
            STACK[index],
            index > 0 && "-ml-4",
          )}
        >
          <SeatFace seat={{ person, kind: seatKind(person) }} />
        </span>
      ))}
      {people.length > 1 && (
        <span className="z-10 ml-1 grid h-6 min-w-6 shrink-0 place-items-center rounded-full bg-interactive px-1.5 text-caption font-semibold tabular-nums text-card">
          {people.length}
        </span>
      )}
    </div>
  );
}

export type DragScope = {
  board: Board | undefined;
  semesterId: string;
  /** The room on screen, when it is one: the others come in a tray beside it. */
  roomId?: string;
  /** Who is picked in that room, and how to let them go once they moved. */
  chosen?: readonly string[];
  release?: (ids: readonly string[]) => void;
};

function listen(session: DragSession): () => void {
  const controller = new AbortController();
  const options = { signal: controller.signal };
  const captured = { ...options, capture: true };
  document.addEventListener("pointerdown", (event) => session.down(event), options);
  globalThis.addEventListener("click", (event) => session.click(event), captured);
  globalThis.addEventListener("pointermove", (event) => session.move(event), options);
  globalThis.addEventListener("pointerup", (event) => session.up(event), options);
  globalThis.addEventListener("pointercancel", () => session.cancel(), options);
  globalThis.addEventListener("blur", () => session.cancel(), options);
  globalThis.addEventListener("keydown", (event) => session.key(event), captured);
  document.addEventListener("selectstart", (event) => session.still(event), options);
  document.addEventListener("dragstart", (event) => session.still(event), options);
  return () => {
    controller.abort();
    session.stop();
  };
}

/**
 * Moving people by dragging them to a room. Touch keeps scrolling: there Mover and Trocar de turma
 * do this, and they are the way by keyboard too.
 */
export function DragLayer(scope: DragScope): ReactElement | null {
  const { run, busy } = useDecide(scope.semesterId);
  const [flight, setFlight] = useState<Flight | null>(null);
  const ghost = useRef<HTMLDivElement>(null);
  const context = useRef<Omit<Context, "ghost"> | null>(null);
  useLayoutEffect(() => {
    context.current = {
      board: scope.board,
      roomId: scope.roomId,
      chosen: scope.chosen ?? [],
      busy,
      show: (next) => flushSync(() => setFlight(next)),
      drop: (people, room) => {
        const selection = people.map((person) => ({ id: person.id, version: person.version }));
        void run(
          { action: "move", planId: room.id, planVersion: room.version, selection },
          formatMessage(copyPt.formatIn, roomTitle(room)),
        ).then((changed) => changed && scope.release?.(people.map(({ id }) => id)));
      },
    };
  });
  useEffect(() => {
    const read = (): Context => {
      const current = context.current;
      if (!current) throw new Error("drag context");
      return { ...current, ghost: ghost.current };
    };
    return listen(new DragSession(read));
  }, []);
  useLayoutEffect(() => {
    if (flight && ghost.current && !ghost.current.style.transform)
      ghost.current.style.transform = at({ left: FAR, top: FAR });
  }, [flight]);
  if (!flight) return null;
  return createPortal(
    <>
      {flight.tray && <Tray {...flight.tray} />}
      <Ghost ghost={ghost} people={flight.people} />
    </>,
    document.body,
  );
}
