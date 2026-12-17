import copyPt from "../../i18n/pt";
import { mayMove, roomsFor, type Person, type Room } from "./model";

const EDGE = 72;
/** Pixels a millisecond, so a slow screen scrolls as far as a fast one. */
const FASTEST = 1.1;
/** A card shows its name, its time and its seats in this share of its height. */
const IN_SIGHT = 0.6;
const FACE = 40;
const SCROLL = "[data-scroll]";

export type Point = { left: number; top: number };
export type Box = { left: number; top: number; width: number };
export type Places = { title: string; rooms: Room[]; box: Box };

/** The same rule as Mover: rooms that take every one of them, with a seat for each. */
export function targets(rooms: readonly Room[], people: readonly Person[]): Room[] {
  const [first] = people;
  if (!first) return [];
  const ids = new Set(people.map((person) => person.roomId));
  return roomsFor(rooms, { person: first, amount: people.length }).filter(
    (room) => !ids.has(room.id),
  );
}

/** Whoever is picked goes along, when the one under the pointer is picked too. */
export function company(
  id: string,
  { people, chosen }: { people: readonly Person[]; chosen: readonly string[] },
): Person[] {
  const byId = new Map(people.map((person) => [person.id, person]));
  const first = byId.get(id);
  if (!first || !mayMove(first)) return [];
  if (!chosen.includes(id)) return [first];
  const others = chosen
    .filter((one) => one !== id)
    .map((one) => byId.get(one))
    .filter((person): person is Person => person !== undefined && mayMove(person))
    .filter((person) => person.stageId === first.stageId);
  return [first, ...others];
}

const all = (selector: string): HTMLElement[] => [
  ...document.querySelectorAll<HTMLElement>(selector),
];
export const sourceOf = (id: string, within: ParentNode = document): HTMLElement | null =>
  within.querySelector(`[data-drag="${CSS.escape(id)}"]`);

function answer(
  room: string,
  { rooms, home }: { rooms: ReadonlySet<string>; home: string },
): string {
  if (rooms.has(room)) return "yes";
  return room === home ? "home" : "no";
}

export function mark(people: readonly Person[], rooms: ReadonlySet<string>): void {
  document.documentElement.dataset.dragging = "";
  for (const { id } of people) {
    const source = sourceOf(id);
    if (source) source.dataset.lifted = "";
  }
  const home = people[0]?.roomId ?? "";
  for (const place of all("[data-drop]"))
    place.dataset.can = answer(place.dataset.drop ?? "", { rooms, home });
}

export function hover(place: HTMLElement | null): void {
  for (const old of all("[data-over]")) delete old.dataset.over;
  if (place) place.dataset.over = "";
}

export function unmark(): void {
  hover(null);
  delete document.documentElement.dataset.dragging;
  for (const place of all("[data-can]")) delete place.dataset.can;
  for (const source of all("[data-lifted]")) delete source.dataset.lifted;
}

export const scrollTop = (): number => document.querySelector(SCROLL)?.scrollTop ?? 0;

function nearness(top: number, { start, end }: { start: number; end: number }): number {
  if (top < start + EDGE) return top - start - EDGE;
  if (top > end - EDGE) return top - end + EDGE;
  return 0;
}

/** Near the top or the bottom of the list it scrolls, faster the closer it gets. */
export function scrollStep(top: number, elapsed: number): void {
  const list = document.querySelector(SCROLL);
  if (!list) return;
  const box = list.getBoundingClientRect();
  const near = nearness(top, { start: box.top, end: box.bottom });
  if (near !== 0)
    list.scrollTop += (Math.max(-EDGE, Math.min(EDGE, near)) / EDGE) * FASTEST * elapsed;
}

/** In a room the others are not on screen, so they come beside it, where its aside lives. */
export function besideRoom(rooms: Room[]): Places | null {
  const box = document.querySelector("[data-beside]")?.getBoundingClientRect();
  if (!box) return null;
  return {
    title: copyPt.renewalChangeRoom,
    rooms,
    box: { left: box.left, top: box.top, width: box.width },
  };
}

function inSight(list: Element, room: Room): boolean {
  const { top, bottom } = list.getBoundingClientRect();
  const box = list.querySelector(`[data-drop="${CSS.escape(room.id)}"]`)?.getBoundingClientRect();
  if (!box) return false;
  return Math.min(box.bottom, bottom) - Math.max(box.top, top) >= box.height * IN_SIGHT;
}

type Grid = { list: Element; card: DOMRect; grid: DOMRect };

function gridOf(): Grid | null {
  const list = document.querySelector(SCROLL);
  const card = list?.querySelector("li")?.getBoundingClientRect();
  const grid = list?.querySelector("ul")?.getBoundingClientRect();
  return list && card && grid ? { list, card, grid } : null;
}

/** In the school, only when a room that takes them is out of sight: scrolled away or filtered. */
export function overSchool(
  people: readonly Person[],
  { rooms, point }: { rooms: Room[]; point: Point },
): Places | null {
  const found = gridOf();
  if (!found) return null;
  const { list, card, grid } = found;
  if (rooms.length > 0 && rooms.every((room) => inSight(list, room))) return null;
  // One column of the grid, on the side away from the person.
  const away = point.left < grid.left + grid.width / 2;
  return {
    title: people[0]?.roomId ? copyPt.renewalChangeRoom : copyPt.renewalFitIn,
    rooms,
    box: {
      left: away ? grid.right - card.width : grid.left,
      top: list.getBoundingClientRect().top,
      width: card.width,
    },
  };
}

export const at = ({ left, top }: Point): string =>
  `translate3d(${left - FACE / 2}px, ${top - FACE / 2}px, 0)`;

const MOVE_MS = 280;
const EASE = "cubic-bezier(0.2, 0, 0, 1)";
const isStill = (): boolean =>
  globalThis.matchMedia("(prefers-reduced-motion: reduce)").matches || document.hidden;

/** The face lands on its new seat, or goes back to the one it never left. */
export async function land(
  ghost: HTMLElement | null,
  { from, to }: { from: Point; to: Element | null },
): Promise<void> {
  if (!ghost || isStill()) return;
  const box = to?.getBoundingClientRect();
  const end = box
    ? { left: box.left + Math.min(box.width, box.height) / 2, top: box.top + box.height / 2 }
    : from;
  await ghost
    .animate([{ transform: at(from) }, { transform: at(end), opacity: box ? 1 : 0 }], {
      duration: MOVE_MS,
      easing: EASE,
    })
    .finished.catch(() => null);
}
