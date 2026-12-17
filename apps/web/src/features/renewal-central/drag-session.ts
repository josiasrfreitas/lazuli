import {
  at,
  besideRoom,
  company,
  hover,
  land,
  mark,
  overSchool,
  scrollStep,
  scrollTop,
  sourceOf,
  targets,
  unmark,
  type Places,
  type Point,
} from "./drag-dom";
import type { Board, Person, Room } from "./model";

const THRESHOLD = 6;
const LONGEST_FRAME = 50;
/** What sits on a person and has its own click. */
const OWN_CLICK = "input, a, [role=checkbox], button:not([data-focus])";

export type Flight = { people: Person[]; tray: Places | null };

/** What the page knows at the moment of each event. */
export type Context = {
  board: Board | undefined;
  roomId: string | undefined;
  chosen: readonly string[];
  busy: boolean;
  ghost: HTMLElement | null;
  show: (flight: Flight | null) => void;
  drop: (people: Person[], room: Room) => void;
};

type Press = { id: string; at: Point; pointer: number };
type Flying = { people: Person[]; rooms: Room[] };

const pointOf = (event: PointerEvent): Point => ({ left: event.clientX, top: event.clientY });
const distance = (from: Point, to: Point): number =>
  Math.hypot(to.left - from.left, to.top - from.top);

function pressOf(event: PointerEvent): Press | null {
  if (event.button !== 0 || event.pointerType === "touch" || !(event.target instanceof Element))
    return null;
  const source = event.target.closest<HTMLElement>("[data-drag]");
  const own = event.target.closest(OWN_CLICK);
  if (!source || (own && source.contains(own) && own !== source)) return null;
  return { id: source.dataset.drag ?? "", at: pointOf(event), pointer: event.pointerId };
}

/**
 * One drag at a time over the whole page. While it lasts only attributes change, so a school of
 * 700 is not drawn again at each move.
 */
export class DragSession {
  private pressed: Press | null = null;
  private flying: Flying | null = null;
  private point: Point = { left: 0, top: 0 };
  private over: HTMLElement | null = null;
  private frame = 0;
  private drawn = 0;
  private scrolled = 0;
  private tray = false;
  /** The press was a drag, also after Esc: its click, whenever it comes, opens nobody. */
  private spent = false;

  constructor(private readonly read: () => Context) {}

  down(event: PointerEvent): void {
    this.spent = false;
    this.pressed = pressOf(event);
  }

  move(event: PointerEvent): void {
    if (!this.pressed || event.pointerId !== this.pressed.pointer) return;
    this.point = pointOf(event);
    // Released outside the window: there was no pointerup to tell.
    if (event.buttons === 0) this.end(false);
    else if (!this.flying && distance(this.pressed.at, this.point) > THRESHOLD)
      this.start(this.pressed.id);
  }

  up(event: PointerEvent): void {
    this.point = pointOf(event);
    this.end(true);
  }

  cancel(): void {
    this.end(false);
  }

  key(event: KeyboardEvent): void {
    if (event.key !== "Escape" || !this.flying) return;
    event.preventDefault();
    event.stopPropagation();
    this.end(false);
  }

  click(event: MouseEvent): void {
    // A click from the keyboard has no press behind it.
    if (!this.spent || event.detail === 0) return;
    this.spent = false;
    event.preventDefault();
    event.stopPropagation();
  }

  still(event: Event): void {
    if (this.pressed) event.preventDefault();
  }

  stop(): void {
    cancelAnimationFrame(this.frame);
    unmark();
  }

  private start(id: string): void {
    const { board, roomId, chosen, busy } = this.read();
    const people = board ? company(id, { people: board.people, chosen: roomId ? chosen : [] }) : [];
    if (!board || people.length === 0 || busy) {
      this.pressed = null;
      return;
    }
    this.flying = { people, rooms: targets(board.rooms, people) };
    this.scrolled = scrollTop();
    this.show();
    this.drawn = performance.now();
    this.frame = requestAnimationFrame((now) => this.draw(now));
  }

  private show(): void {
    if (!this.flying) return;
    const { people, rooms } = this.flying;
    const context = this.read();
    const tray = context.roomId
      ? besideRoom(rooms)
      : overSchool(people, { rooms, point: this.point });
    this.tray = tray !== null;
    context.show({ people, tray });
    const ghost = this.read().ghost;
    if (ghost) ghost.style.transform = at(this.point);
    mark(people, new Set(rooms.map((room) => room.id)));
  }

  private draw(now: number): void {
    if (!this.flying) return;
    scrollStep(this.point.top, Math.min(LONGEST_FRAME, now - this.drawn));
    this.drawn = now;
    // By the edge or by the wheel, a room that was in sight can leave it.
    const top = scrollTop();
    if (top !== this.scrolled && !this.tray) this.show();
    this.scrolled = top;
    const { ghost } = this.read();
    if (ghost) ghost.style.transform = at(this.point);
    this.aim();
    this.frame = requestAnimationFrame((next) => this.draw(next));
  }

  private aim(): void {
    if (!this.flying) return;
    const place =
      document
        .elementFromPoint(this.point.left, this.point.top)
        ?.closest<HTMLElement>("[data-drop]") ?? null;
    const ids = new Set(this.flying.rooms.map((room) => room.id));
    const next = place && ids.has(place.dataset.drop ?? "") ? place : null;
    if (next === this.over) return;
    this.over = next;
    hover(next);
  }

  private end(drop: boolean): void {
    this.pressed = null;
    if (!this.flying) return;
    cancelAnimationFrame(this.frame);
    const { people, rooms } = this.flying;
    const room = drop ? rooms.find((item) => item.id === this.over?.dataset.drop) : undefined;
    const target = this.landing(people, room);
    this.flying = null;
    this.over = null;
    const context = this.read();
    if (room) context.drop(people, room);
    unmark();
    void land(context.ghost, { from: this.point, to: target }).then(() => {
      if (!this.flying) this.read().show(null);
    });
    this.spent = true;
  }

  private landing(people: Person[], room: Room | undefined): Element | null {
    const [first] = people;
    if (!first) return null;
    if (!room) return sourceOf(first.id);
    if (!this.over?.isConnected) return null;
    return sourceOf(first.id, this.over) ?? this.over;
  }
}
