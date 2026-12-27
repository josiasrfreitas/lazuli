import { useRef, type KeyboardEvent, type ReactElement } from "react";

import { AvatarVacant, cn, InlineSkeleton } from "@lazuli/ui";

import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import { IntentLink } from "~/components/intent-link";
import { personHref, roomHref, type Place } from "./location";
import { groupOf, GROUPS, isFocused, roomTitle, type RoomState, type Seat } from "./model";
import { useReorder } from "./motion";
import { SeatLink } from "./seat";

const PER_LINE = 8;
const ROOM_SEATS = PER_LINE * 2;
const SKELETON_SEATS = 12;
const QUIET = new Set(["stays", "confirmed", "unknown"]);
/** Faces that fit beside the names of one, two or three groups on the same line. */
const FACES = [0, PER_LINE - 2, PER_LINE / 2, 2];
export const LINE = "grid grid-cols-[repeat(8,2rem)] justify-between gap-y-2";

/** Arrow keys walk the seats, so a room is one stop for Tab. */
export function walk(event: KeyboardEvent<HTMLElement>): void {
  const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: PER_LINE, ArrowUp: -PER_LINE }[event.key];
  if (step === undefined) return;
  const seats = [...event.currentTarget.querySelectorAll<HTMLElement>("a")];
  const next = seats[seats.indexOf(document.activeElement as HTMLElement) + step];
  if (!next) return;
  event.preventDefault();
  next.focus();
}

type Layout = {
  stay: Seat[];
  hidden: number;
  /** Empty places drawn one by one, or a single one with the figure when lines are short. */
  vacant: number;
  together: boolean;
  groups: { label: string; total: number; seats: Seat[] }[];
};

function groupsOf({ seats }: RoomState): Layout["groups"] {
  const others = GROUPS.slice(1).flatMap(({ id, label }) => {
    const members = seats.filter((seat) => groupOf(seat) === id);
    return members.length > 0 ? [{ label, members }] : [];
  });
  let faces = FACES.at(others.length) ?? 0;
  return others.map(({ label, members }, index) => {
    const share = Math.max(1, faces - (others.length - index - 1));
    const shown = members.slice(0, share);
    faces -= shown.length;
    return { label, total: members.length, seats: shown };
  });
}

/** Who stays comes first; the others have a name. Whoever needs nothing gives way to a count. */
function arrange(state: RoomState, current: string | undefined): Layout {
  const groups = groupsOf(state);
  const all = state.seats.filter((seat) => groupOf(seat) === "stay");
  const { vacant } = state.room;
  const limit = groups.length > 0 && all.length < PER_LINE ? PER_LINE : ROOM_SEATS;
  const together = vacant > 1 && all.length + vacant > limit;
  const extra = all.length + (together ? 1 : vacant) - limit;
  const quiet = new Set(
    all
      .toReversed()
      .filter((seat) => QUIET.has(seat.kind) && seat.person.id !== current)
      .slice(0, extra > 0 ? extra + 1 : 0)
      .map((seat) => seat.person.id),
  );
  return {
    stay: all.filter((seat) => !quiet.has(seat.person.id)),
    hidden: quiet.size,
    vacant,
    together,
    groups,
  };
}

function Waiting(): ReactElement {
  return (
    <div className="min-h-18">
      <div className={LINE}>
        {Array.from({ length: SKELETON_SEATS }, (_unused, index) => (
          <InlineSkeleton key={index} className="size-8" />
        ))}
      </div>
    </div>
  );
}

type SeatsProps = { state: RoomState; place: Place; semesterId: string; current?: string };

function Hidden({ amount, state, place }: SeatsProps & { amount: number }): ReactElement {
  return (
    <IntentLink
      aria-label={formatMessage(copyPt.renewalMoreIn, amount, roomTitle(state.room))}
      className="lz-arrive grid size-8 place-items-center rounded-full text-caption font-semibold tabular-nums text-muted-foreground outline-none transition-colors duration-fast hover:text-foreground focus-visible:shadow-focus"
      href={roomHref(state.room.id, place)}
      tabIndex={-1}
    >
      +{amount}
    </IntentLink>
  );
}

/** The drawing of a room: eight seats a line, in the same place at every size of the school. */
function Drawing(props: SeatsProps): ReactElement {
  const { state, place, semesterId, current } = props;
  const list = useRef<HTMLDivElement>(null);
  const layout = arrange(state, current);
  useReorder(list, state.seats.map((seat) => seat.person.id + groupOf(seat)).join(","));
  const first = layout.stay[0] ?? layout.groups[0]?.seats[0];
  const face = (seat: Seat): ReactElement => (
    <SeatLink
      key={seat.person.id}
      current={seat.person.id === current}
      dimmed={!isFocused(place.filter, seat) && current === undefined}
      href={personHref(seat.person.id, { ...place, list: "turma" })}
      replace={current !== undefined}
      seat={seat}
      semesterId={semesterId}
      tabIndex={seat === first ? 0 : -1}
    />
  );
  return (
    <div
      ref={list}
      aria-label={formatMessage(copyPt.renewalSeatsOf, state.room.taken, state.room.capacity)}
      className="grid min-h-18 content-start gap-2"
      onKeyDown={walk}
      role="group"
    >
      <div className={cn(LINE, "empty:hidden")}>
        {layout.stay.map(face)}
        {layout.hidden > 0 && <Hidden {...props} amount={layout.hidden} />}
        {Array.from({ length: layout.together ? 1 : layout.vacant }, (_unused, index) => (
          <AvatarVacant
            key={`vacant-${index}`}
            className={cn("lz-arrive", place.filter !== "todas" && !current && "opacity-30")}
            count={layout.together ? layout.vacant : undefined}
          />
        ))}
      </div>
      {layout.groups.length > 0 && (
        <div className="flex min-h-8 flex-wrap items-center gap-4">
          {layout.groups.map((group) => (
            <div key={group.label} className="flex min-w-0 items-center gap-2">
              <span className="text-caption font-medium whitespace-nowrap text-foreground">
                {group.label} <span className="tabular-nums">{group.total}</span>
              </span>
              <span className="flex flex-wrap gap-2">{group.seats.map(face)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function Seats({
  state,
  ...props
}: Omit<SeatsProps, "state"> & { state: RoomState | undefined }): ReactElement {
  return state ? <Drawing {...props} state={state} /> : <Waiting />;
}
