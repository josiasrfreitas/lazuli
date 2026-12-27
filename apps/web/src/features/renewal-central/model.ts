import type { RouterOutputs } from "@lazuli/api";
import { exitRiskReasonLabels } from "@lazuli/validators";

import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import { compactSchedule } from "~/features/class-formation/shared";
import { formatScheduleType } from "~/features/classes/labels";
import { pptTeacherLabel } from "~/lib/format";

type Central = RouterOutputs["semesterOrganization"]["central"];
export type Board = Central["board"];
export type Room = Board["rooms"][number];
export type Person = Board["people"][number];
export type PersonDetail = Central["person"];
export type Balance = Board["balance"];

/** How a person is drawn. Everything it depends on was decided by the server. */
export type SeatKind =
  | "stays"
  | "unknown"
  | "confirmed"
  | "risk"
  | "leaving"
  | "new"
  | "finishing"
  | "finished";
export type Seat = { person: Person; kind: SeatKind };
export type Group = "stay" | "new" | "leave" | "finish";

export const FILTERS = ["atencao", "saem", "novos", "concluem", "prontas", "faltando"] as const;
export type Filter = (typeof FILTERS)[number] | "todas";

export type RoomState = {
  room: Room;
  seats: Seat[];
  /** How many people the room needs to stand, when the server says it does not. */
  short: number;
  ready: boolean;
};

export function seatKind(person: Person): SeatKind {
  if (person.exit) return "leaving";
  if (person.finishing) return person.finishing === "done" ? "finished" : "finishing";
  if (person.confirmation) return "confirmed";
  if (person.hold.length > 0) return "risk";
  if (person.entry) return "new";
  return person.gaps.length > 0 ? "unknown" : "stays";
}
const seatOf = (person: Person): Seat => ({ person, kind: seatKind(person) });

export function groupOf({ person, kind }: Seat): Group {
  if (kind === "leaving") return "leave";
  if (kind === "finishing" || kind === "finished") return "finish";
  return person.entry ? "new" : "stay";
}
export const GROUPS: readonly { id: Group; label: string }[] = [
  { id: "stay", label: copyPt.renewalStaying },
  { id: "new", label: copyPt.analyticsForecastEntrants },
  { id: "leave", label: copyPt.analyticsForecastLeaving },
  { id: "finish", label: copyPt.renewalFinishing },
];

/** Something is owed and has no date, or the date has passed. Not knowing is not owing. */
export const isLate = ({ entry, exit }: Person): boolean =>
  !exit && (entry?.state === "pending" || entry?.state === "overdue");
const isSettled = ({ person, kind }: Seat): boolean =>
  kind === "confirmed" || (person.entry?.state === "ready" && kind === "new");

const ORDER: Record<SeatKind, number> = {
  risk: 0,
  unknown: 1,
  stays: 2,
  confirmed: 3,
  new: 4,
  finishing: 5,
  leaving: 6,
  finished: 7,
};
const sorted = (people: readonly Person[]): Seat[] =>
  people
    .map((person) => seatOf(person))
    .toSorted(
      (one, other) =>
        ORDER[one.kind] - ORDER[other.kind] ||
        one.person.name.localeCompare(other.person.name, "pt-BR"),
    );

export function roomState(
  room: Room,
  { people, minimum }: { people: readonly Person[]; minimum: number },
): RoomState {
  const seats = sorted(people);
  const coming = seats.filter((seat) => ["stay", "new"].includes(groupOf(seat)));
  return {
    room,
    seats,
    short: room.belowMinimum ? Math.max(0, minimum - room.taken) : 0,
    ready: !room.belowMinimum && coming.length > 0 && seats.every((seat) => isDecided(seat)),
  };
}
const isDecided = (seat: Seat): boolean =>
  isSettled(seat) || seat.kind === "leaving" || seat.kind === "finished";

export function roomStates({ rooms, people, settings }: Board): RoomState[] {
  const byRoom = new Map<string | null, Person[]>();
  for (const person of people)
    byRoom.set(person.roomId, [...(byRoom.get(person.roomId) ?? []), person]);
  return rooms.map((room) =>
    roomState(room, { people: byRoom.get(room.id) ?? [], minimum: settings.minimum }),
  );
}
export const unplacedSeats = ({ people }: Board): Seat[] =>
  sorted(people.filter((person) => person.roomId === null));

/** Who a filter speaks of. The other filters speak of rooms. */
const ABOUT: Partial<Record<Filter, (seat: Seat) => boolean>> = {
  saem: (seat) => groupOf(seat) === "leave",
  novos: (seat) => groupOf(seat) === "new",
  concluem: (seat) => groupOf(seat) === "finish",
  faltando: ({ person }) => person.gaps.length > 0,
};
export const countsPeople = (filter: Filter): boolean => ABOUT[filter] !== undefined;

const needsAttention = ({ person, kind }: Seat): boolean => kind === "risk" || isLate(person);

export function matchesFilter(filter: Filter, state: RoomState): boolean {
  if (filter === "todas") return true;
  if (filter === "prontas") return state.ready;
  if (filter === "atencao")
    return state.short > 0 || state.seats.some((seat) => needsAttention(seat));
  return state.seats.some((seat) => ABOUT[filter]?.(seat));
}

/** A semester that ended is only read. */
export const isOver = ({ today, semester }: Pick<Board, "today" | "semester">): boolean =>
  today > semester.end;

/** Who has no room, under the same filter. */
export function unplacedUnder(filter: Filter, seats: readonly Seat[]): Seat[] {
  if (filter === "prontas") return [];
  const about = ABOUT[filter];
  if (about) return seats.filter((seat) => about(seat));
  return seats.filter((seat) => seat.kind !== "leaving" && seat.kind !== "finished");
}

/** The people listed by name on a card, when the filter is about a reason and not a group. */
export function casesUnder(filter: Filter, seats: readonly Seat[]): Seat[] {
  if (filter === "atencao") return seats.filter((seat) => needsAttention(seat));
  if (filter === "faltando") return seats.filter(({ person }) => person.gaps.length > 0);
  if (filter === "concluem") return seats.filter(({ kind }) => kind === "finishing");
  return [];
}

/** Whether a face stays strong under a filter that shows the whole room. */
export function isFocused(filter: Filter, seat: Seat): boolean {
  const about = ABOUT[filter];
  if (filter === "atencao") return needsAttention(seat);
  return about === undefined || about(seat);
}

export function filterAmount(
  filter: Filter,
  { states, seats }: { states: readonly RoomState[]; seats: readonly Seat[] },
): number {
  const about = ABOUT[filter];
  return about
    ? seats.filter((seat) => about(seat)).length
    : states.filter((state) => matchesFilter(filter, state)).length;
}

export function counted(value: number, [one, many]: readonly [string, string]): string {
  return formatMessage(value === 1 ? one : many, value);
}

/** A room of mixed stages goes by its teacher, as in the rest of the app. */
export function roomTitle({ stage, scheduleType, teacher }: Room): string {
  if (stage) return stage;
  return scheduleType === "PERSONALIZED"
    ? pptTeacherLabel(teacher)
    : formatScheduleType(scheduleType);
}
export function roomSchedule(room: Room, width: "short" | "long" = "short"): string {
  const when = room.slots.length > 0 ? compactSchedule(room.slots, width) : copyPt.timetableToSet;
  return room.format === "ONLINE" ? `${when}, ${copyPt.online.toLocaleLowerCase("pt-BR")}` : when;
}

const DATE_LETTERS = "0000-00-00".length;
const DATE_PARTS = 3;
export function fullDate(value: string): string {
  return value.slice(0, DATE_LETTERS).split("-").toReversed().join("/");
}
export const dayMonth = (value: string): string =>
  fullDate(value)
    .split("/")
    .slice(0, DATE_PARTS - 1)
    .join("/");

const RISK_LABELS = new Map<string, string>(Object.entries(exitRiskReasonLabels));
export const riskLabel = (reason: string): string => RISK_LABELS.get(reason) ?? reason;

/** In the order someone new goes through them. */
const ENTRY: readonly { label: string; missing: string }[] = [
  { label: copyPt.enrollmentFee, missing: copyPt.renewalMissingEnrollment },
  { label: copyPt.materials, missing: copyPt.renewalMissingMaterial },
  { label: copyPt.contract, missing: copyPt.renewalMissingSignature },
];

type Owed = { state: string; date: string | null } | null;
export const SETTLED = new Set(["paid", "waived", "signed"]);

function owedNote(item: Owed, { label, missing }: { label: string; missing: string }): string {
  if (!item || item.state === "unknown") return copyPt.renewalEntryUnknown;
  if (!item.date) return missing;
  const format = item.state === "overdue" ? copyPt.renewalOverdueSince : copyPt.renewalDatedUntil;
  return formatMessage(format, label, dayMonth(item.date));
}

/** The next thing someone new still owes. One is enough: the page says the rest. */
export function entryNote({ entry, financeGap }: Person): string {
  if (!entry) return "";
  if (entry.state === "ready") return copyPt.renewalReadyToStart;
  const items = [entry.enrollment, entry.material, entry.signature];
  if (items.includes(null)) return financeGap ?? copyPt.renewalEntryUnknown;
  const index = items.findIndex((item) => item !== null && !SETTLED.has(item.state));
  const owed = ENTRY.at(index);
  return index === -1 || !owed
    ? copyPt.renewalEntryUnknown
    : owedNote(items.at(index) ?? null, owed);
}

/** The exception in a few words; nothing when the person simply stays. */
export function seatNote({ person, kind }: Seat): string {
  if (person.exit)
    return person.exit.lastDay
      ? formatMessage(copyPt.renewalLeavesOn, dayMonth(person.exit.lastDay))
      : copyPt.renewalLeaves;
  if (kind === "finishing") return copyPt.renewalFinishingOpen;
  if (kind === "finished") return copyPt.renewalFinishesCourse;
  if (kind === "risk") return [...person.hold, ...person.warn][0] ?? "";
  if (person.entry) return entryNote(person);
  if (kind === "unknown") return gapsNote(person);
  return person.warn[0] ?? "";
}
export function gapsNote({ gaps }: Person): string {
  const [first] = gaps;
  if (!first) return "";
  return gaps.length > 1 ? formatMessage(copyPt.renewalAndMore, first, gaps.length - 1) : first;
}

const STATES: Record<SeatKind, string> = {
  stays: "",
  unknown: "",
  confirmed: copyPt.renewalConfirmed,
  risk: copyPt.atRisk,
  leaving: "",
  new: copyPt.new,
  finishing: copyPt.lastStage,
  finished: "",
};
/** The balloon: the state in words, then its reason. */
export function seatStory(seat: Seat): string {
  const { person, kind } = seat;
  const reason = {
    leaving: [seatNote(seat), person.exit ? exitReason(person.exit) : ""],
    risk: [STATES.risk, person.hold.join(", ")],
    unknown: ["", person.gaps.join(", ")],
  };
  const parts =
    kind === "leaving" || kind === "risk" || kind === "unknown"
      ? reason[kind]
      : [STATES[kind], kind === "confirmed" ? "" : seatNote(seat)];
  return parts.filter(Boolean).join(": ");
}

/** What a command accepts, read from the state the server gave. The server still decides. */
const open = (person: Person): boolean => !person.exit && person.finishing !== "done";
export const mayConfirm = (person: Person): boolean =>
  !person.entry && !person.confirmation && !person.exit && person.finishing === null;
export const mayUnconfirm = (person: Person): boolean =>
  person.confirmation !== null && !person.exit;
/** Also with the semester under way: whoever was not published has no enrollment in it yet. */
export const mayMove = (person: Person): boolean =>
  open(person) && !person.publishedAt && person.stageId !== null;
export const mayFinish = (person: Person): boolean =>
  open(person) && person.exitFlow === "central" && person.finishing === "open";

/** Seats are a reference, so a full room still takes people. Only a VIP room holds one alone. */
export const takes = (room: Room, amount: number): boolean =>
  room.scheduleType !== "VIP" || room.vacant >= amount;

/** The first choices are the rooms with a seat for everyone. */
export const seatedFirst = (rooms: readonly Room[], amount: number): Room[] =>
  rooms.toSorted((one, other) => Number(other.vacant >= amount) - Number(one.vacant >= amount));

/** How full the room is, saying it when these people would go over. */
export const occupancy = ({ taken, capacity, vacant }: Room, amount: number): string =>
  vacant >= amount
    ? `${taken}/${capacity}`
    : formatMessage(copyPt.renewalRoomOver, taken, capacity);

/** Rooms that could take this person: the same stage, or a personal one. */
export const roomsFor = (
  rooms: readonly Room[],
  { person, amount = 1 }: { person: Person; amount?: number },
): Room[] =>
  seatedFirst(
    rooms.filter(
      (room) =>
        room.id !== person.roomId &&
        takes(room, amount) &&
        (room.scheduleType === "PERSONALIZED" || room.stageId === person.stageId),
    ),
    amount,
  );

/** The reason from the list, then what was written about it. */
export const exitReason = ({ reasonCode, reason }: NonNullable<Person["exit"]>): string =>
  [reasonCode ? riskLabel(reasonCode) : "", reason ?? ""].filter(Boolean).join(": ");
