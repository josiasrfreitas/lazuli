"use client";

import { useEffect, useLayoutEffect, useRef, useState, type ReactElement } from "react";
import { createPortal, flushSync } from "react-dom";

import { cn } from "@lazuli/ui";

import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import { useDecide } from "./commands";
import { DROP } from "./drag-marks";
import {
  mayMove,
  roomSchedule,
  roomsFor,
  roomTitle,
  seatKind,
  type Board,
  type Person,
  type Room,
} from "./model";
import { SeatFace } from "./seat";

const THRESHOLD = 6;
const EDGE = 72;
/** Pixels a millisecond, so a slow screen scrolls as far as a fast one. */
const FASTEST = 1.1;
const LONGEST_FRAME = 50;
const FACES = 3;
/** A card shows its name, its time and its seats in this share of its height. */
const IN_SIGHT = 0.6;
const FACE = 40;
const FAR = -100;
const MOVE_MS = 280;
const EASE = "cubic-bezier(0.2, 0, 0, 1)";
const TRAY_ROOM = 160;
const STACK = ["z-3", "z-2", "z-1"] as const;
/** What sits on a person and has its own click. */
const OWN_CLICK = "input, a, [role=checkbox], button:not([data-focus])";

const isStill = (): boolean =>
  globalThis.matchMedia("(prefers-reduced-motion: reduce)").matches || document.hidden;

/** The same rule as Mover: rooms that take every one of them, with a seat for each. */
function targets(rooms: readonly Room[], people: readonly Person[]): Room[] {
  const [first] = people;
  if (!first) return [];
  const ids = new Set(people.map((person) => person.roomId));
  return roomsFor(rooms, first, people.length).filter((room) => !ids.has(room.id));
}

/** Whoever is picked goes along, when the one under the pointer is picked too. */
function company(id: string, people: readonly Person[], chosen: readonly string[]): Person[] {
  const find = (one: string): Person | undefined => people.find((item) => item.id === one);
  const first = find(id);
  if (!first || !mayMove(first)) return [];
  if (!chosen.includes(id)) return [first];
  const others = chosen
    .filter((one) => one !== id)
    .map(find)
    .filter((person): person is Person => person !== undefined && mayMove(person))
    .filter((person) => person.stageId === first.stageId);
  return [first, ...others];
}

const all = (selector: string): HTMLElement[] => [
  ...document.querySelectorAll<HTMLElement>(selector),
];
const sourceOf = (id: string, within: ParentNode = document): HTMLElement | null =>
  within.querySelector(`[data-drag="${CSS.escape(id)}"]`);

function mark(people: readonly Person[], rooms: ReadonlySet<string>): void {
  document.documentElement.dataset.dragging = "";
  for (const { id } of people) sourceOf(id)?.setAttribute("data-lifted", "");
  const home = people[0]?.roomId ?? "";
  for (const place of all("[data-drop]")) {
    const room = place.dataset.drop ?? "";
    place.dataset.can = rooms.has(room) ? "yes" : room === home ? "home" : "no";
  }
}

function hover(place: HTMLElement | null): void {
  for (const old of all("[data-over]")) delete old.dataset.over;
  if (place) place.dataset.over = "";
}

function unmark(): void {
  hover(null);
  delete document.documentElement.dataset.dragging;
  for (const place of all("[data-can]")) delete place.dataset.can;
  for (const source of all("[data-lifted]")) delete source.dataset.lifted;
}

/** Near the top or the bottom of the list it scrolls, faster the closer it gets. */
function scrollStep(y: number, elapsed: number): void {
  const list = document.querySelector("[data-scroll]");
  if (!list) return;
  const { top, bottom } = list.getBoundingClientRect();
  const near = y < top + EDGE ? y - top - EDGE : y > bottom - EDGE ? y - bottom + EDGE : 0;
  if (near !== 0)
    list.scrollTop += (Math.max(-EDGE, Math.min(EDGE, near)) / EDGE) * FASTEST * elapsed;
}

type Box = Pick<DOMRect, "left" | "top" | "width" | "height">;
type Places = { title: string; rooms: Room[]; box: Box };
type Flight = { people: Person[]; tray: Places | null };
type Point = { x: number; y: number };

/** In a room the others are not on screen, so they come beside it, where its aside lives. */
function besideRoom(rooms: Room[]): Places | null {
  const box = document.querySelector("[data-beside]")?.getBoundingClientRect();
  if (!box) return null;
  return { title: copyPt.renewalChangeRoom, rooms, box: { ...box.toJSON(), height: 0 } };
}

/** In the school, only when a room that takes them is out of sight: scrolled away or filtered. */
function overSchool(people: readonly Person[], rooms: Room[], x: number): Places | null {
  const list = document.querySelector("[data-scroll]");
  const card = list?.querySelector("li")?.getBoundingClientRect();
  const grid = list?.querySelector("ul")?.getBoundingClientRect();
  if (!list || !card || !grid) return null;
  const { top, bottom } = list.getBoundingClientRect();
  const seen = (room: Room): boolean => {
    const box = list.querySelector(`[data-drop="${CSS.escape(room.id)}"]`)?.getBoundingClientRect();
    if (!box) return false;
    return Math.min(box.bottom, bottom) - Math.max(box.top, top) >= box.height * IN_SIGHT;
  };
  if (rooms.length > 0 && rooms.every(seen)) return null;
  // One column of the grid, on the side away from the person.
  const left = x < grid.left + grid.width / 2 ? grid.right - card.width : grid.left;
  return {
    title: people[0]?.roomId ? copyPt.renewalChangeRoom : copyPt.renewalFitIn,
    rooms,
    box: { left, top, width: card.width, height: 0 },
  };
}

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
        ? { left: `${box.left}px`, right: "16px", bottom: "16px" }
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

const at = ({ x, y }: Point): string => `translate3d(${x - FACE / 2}px, ${y - FACE / 2}px, 0)`;

/** The face lands on its new seat, or goes back to the one it never left. */
function land(ghost: HTMLElement | null, from: Point, to: Element | null): Promise<unknown> {
  if (!ghost || isStill()) return Promise.resolve();
  const box = to?.getBoundingClientRect();
  const end = box
    ? { x: box.left + Math.min(box.width, box.height) / 2, y: box.top + box.height / 2 }
    : from;
  return ghost
    .animate([{ transform: at(from) }, { transform: at(end), opacity: box ? 1 : 0 }], {
      duration: MOVE_MS,
      easing: EASE,
    })
    .finished.catch(() => undefined);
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

/**
 * Dragging is one listener over the page. While it lasts only attributes change, so a school of
 * 700 is not drawn again at each move. Touch keeps scrolling: there Mover and Trocar de turma do
 * this, and they are the way by keyboard too.
 */
export function DragLayer(scope: DragScope): ReactElement | null {
  const latest = useRef(scope);
  const { run, busy } = useDecide(scope.semesterId);
  const command = useRef({ run, busy });
  useLayoutEffect(() => {
    latest.current = scope;
    command.current = { run, busy };
  });
  const [flight, setFlight] = useState<Flight | null>(null);
  const ghost = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let pressed: { id: string; at: Point; pointer: number } | null = null;
    let flying: { people: Person[]; rooms: Room[] } | null = null;
    let point: Point = { x: 0, y: 0 };
    let over: HTMLElement | null = null;
    let frame = 0;
    let drawn = 0;
    let scrolled = 0;
    let tray = false;
    /** The press was a drag, also after Esc: its click, whenever it comes, opens nobody. */
    let spent = false;

    const show = (people: Person[], rooms: Room[]): void => {
      const { roomId } = latest.current;
      const next = roomId ? besideRoom(rooms) : overSchool(people, rooms, point.x);
      tray = next !== null;
      flushSync(() => setFlight({ people, tray: next }));
      if (ghost.current) ghost.current.style.transform = at(point);
      mark(people, new Set(rooms.map((room) => room.id)));
    };
    const draw = (now: number): void => {
      if (!flying) return;
      scrollStep(point.y, Math.min(LONGEST_FRAME, now - drawn));
      drawn = now;
      // By the edge or by the wheel, a room that was in sight can leave it.
      const top = document.querySelector("[data-scroll]")?.scrollTop ?? 0;
      if (top !== scrolled && !tray) show(flying.people, flying.rooms);
      scrolled = top;
      if (ghost.current) ghost.current.style.transform = at(point);
      const place =
        document.elementFromPoint(point.x, point.y)?.closest<HTMLElement>("[data-drop]") ?? null;
      const ids = new Set(flying.rooms.map((room) => room.id));
      const next = place && ids.has(place.dataset.drop ?? "") ? place : null;
      if (next !== over) {
        over = next;
        hover(over);
      }
      frame = requestAnimationFrame(draw);
    };
    const start = (id: string): void => {
      const { board, roomId, chosen = [] } = latest.current;
      const people = board ? company(id, board.people, roomId ? chosen : []) : [];
      if (!board || people.length === 0 || command.current.busy) {
        pressed = null;
        return;
      }
      flying = { people, rooms: targets(board.rooms, people) };
      scrolled = document.querySelector("[data-scroll]")?.scrollTop ?? 0;
      show(people, flying.rooms);
      drawn = performance.now();
      frame = requestAnimationFrame(draw);
    };
    const end = (drop: boolean): void => {
      pressed = null;
      if (!flying) return;
      cancelAnimationFrame(frame);
      const { people, rooms } = flying;
      const room = drop ? rooms.find((item) => item.id === over?.dataset.drop) : undefined;
      const [first] = people;
      const target = room && over?.isConnected ? (sourceOf(first?.id ?? "", over) ?? over) : null;
      flying = null;
      over = null;
      if (room) {
        const selection = people.map((person) => ({ id: person.id, version: person.version }));
        void command.current
          .run(
            { action: "move", planId: room.id, planVersion: room.version, selection },
            formatMessage(copyPt.formatIn, roomTitle(room)),
          )
          .then((changed) => changed && latest.current.release?.(people.map(({ id }) => id)));
      }
      unmark();
      void land(ghost.current, point, room ? target : first ? sourceOf(first.id) : null).then(
        () => {
          if (!flying) setFlight(null);
        },
      );
      spent = true;
    };
    const onClick = (event: MouseEvent): void => {
      // A click from the keyboard has no press behind it.
      if (!spent || event.detail === 0) return;
      spent = false;
      event.preventDefault();
      event.stopPropagation();
    };
    const onDown = (event: PointerEvent): void => {
      spent = false;
      if (event.button !== 0 || event.pointerType === "touch" || !(event.target instanceof Element))
        return;
      const source = event.target.closest<HTMLElement>("[data-drag]");
      const own = event.target.closest(OWN_CLICK);
      if (!source || (own && source.contains(own) && own !== source)) return;
      pressed = {
        id: source.dataset.drag ?? "",
        at: { x: event.clientX, y: event.clientY },
        pointer: event.pointerId,
      };
    };
    const onMove = (event: PointerEvent): void => {
      if (!pressed || event.pointerId !== pressed.pointer) return;
      point = { x: event.clientX, y: event.clientY };
      // Released outside the window: there was no pointerup to tell.
      if (event.buttons === 0) end(false);
      else if (!flying && Math.hypot(point.x - pressed.at.x, point.y - pressed.at.y) > THRESHOLD)
        start(pressed.id);
    };
    const onUp = (event: PointerEvent): void => {
      point = { x: event.clientX, y: event.clientY };
      end(true);
    };
    const onCancel = (): void => end(false);
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== "Escape" || !flying) return;
      event.preventDefault();
      event.stopPropagation();
      end(false);
    };
    const still = (event: Event): void => {
      if (pressed) event.preventDefault();
    };
    const controller = new AbortController();
    const { signal } = controller;
    document.addEventListener("pointerdown", onDown, { signal });
    globalThis.addEventListener("click", onClick, { signal, capture: true });
    globalThis.addEventListener("pointermove", onMove, { signal });
    globalThis.addEventListener("pointerup", onUp, { signal });
    globalThis.addEventListener("pointercancel", onCancel, { signal });
    globalThis.addEventListener("blur", onCancel, { signal });
    globalThis.addEventListener("keydown", onKey, { signal, capture: true });
    document.addEventListener("selectstart", still, { signal });
    document.addEventListener("dragstart", still, { signal });
    return () => {
      controller.abort();
      cancelAnimationFrame(frame);
      unmark();
    };
  }, []);
  useLayoutEffect(() => {
    if (flight && ghost.current && !ghost.current.style.transform)
      ghost.current.style.transform = at({ x: FAR, y: FAR });
  }, [flight]);
  if (!flight) return null;
  const { people, tray } = flight;
  return createPortal(
    <>
      {tray && <Tray {...tray} />}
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
    </>,
    document.body,
  );
}
