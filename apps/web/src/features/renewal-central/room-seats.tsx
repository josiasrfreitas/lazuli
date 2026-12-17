import { useRef, type ReactElement } from "react";

import { Armchair } from "lucide-react";

import { AvatarVacant, Button, cn, EmptyState, InlineSkeleton, NoteCount } from "@lazuli/ui";

import copyPt from "../../i18n/pt";
import { IntentLink } from "~/components/intent-link";
import { personHref, type Place } from "./location";
import { gapsNote, groupOf, GROUPS, seatNote, type RoomState, type Seat } from "./model";
import { useReorder } from "./motion";
import { SeatFace, useOpenPerson } from "./seat";

const SKELETON_SEATS = 12;
const TILE = "flex min-h-24 items-center gap-4 rounded-md p-3";
const TILES = "grid gap-3 sm:grid-cols-2 xl:grid-cols-3";

type SeatsProps = { place: Place; semesterId: string; gaps: boolean };

/** The card is as tall as the face: what it has to say sits beside it, never below a void. */
function SeatTile({ seat, place, semesterId, gaps }: SeatsProps & { seat: Seat }): ReactElement {
  const { person, kind } = seat;
  const open = useOpenPerson(semesterId);
  const note = gaps ? gapsNote(person) : seatNote(seat);
  return (
    <li className={cn(TILE, "bg-background")} data-flip={person.id} data-seat={kind}>
      <SeatFace seat={seat} size="xl" />
      <div className="grid min-w-0 flex-1 justify-items-start gap-0.5">
        <Button
          className="min-h-0 max-w-full text-left text-foreground"
          data-focus={person.id}
          nativeButton={false}
          render={
            <IntentLink
              {...open(person.id)}
              href={personHref(person.id, { ...place, list: "turma" })}
            />
          }
          size="inline"
          variant="link"
        >
          <span className="line-clamp-2 whitespace-normal" translate="no">
            {person.name}
          </span>
        </Button>
        {note && (
          <span
            className={cn(
              "max-w-full truncate text-caption",
              kind === "risk" && !gaps ? "text-warning" : "text-muted-foreground",
              kind === "leaving" && "font-semibold text-foreground",
            )}
            title={note}
          >
            {note}
          </span>
        )}
        <NoteCount count={person.noteCount} />
      </div>
    </li>
  );
}

/** All the empty places at once. */
function Vacancies({ amount }: { amount: number }): ReactElement {
  return (
    <li className={cn(TILE, "border border-dashed border-input")} data-flip="vacant">
      <AvatarVacant count={amount} size="xl" />
      <span className="text-control font-semibold">
        {amount === 1 ? copyPt.vacancy : copyPt.renewalVacancies}
      </span>
    </li>
  );
}

function Waiting(): ReactElement {
  return (
    <div className="grid gap-3">
      <div className="flex h-6 items-center">
        <InlineSkeleton className="w-16" />
      </div>
      <ul className={TILES}>
        {Array.from({ length: SKELETON_SEATS }, (_unused, index) => (
          <li key={index} className={cn(TILE, "bg-background")}>
            <InlineSkeleton className="size-18 shrink-0" />
            <InlineSkeleton className="w-3/5" />
          </li>
        ))}
      </ul>
    </div>
  );
}

function Groups({ state, ...props }: SeatsProps & { state: RoomState }): ReactElement {
  const list = useRef<HTMLDivElement>(null);
  const seats = props.gaps
    ? state.seats.filter(({ person }) => person.gaps.length > 0)
    : state.seats;
  useReorder(list, seats.map((seat) => seat.person.id + groupOf(seat)).join(","));
  const groups = GROUPS.map(({ id, label }) => ({
    id,
    label,
    seats: seats.filter((seat) => groupOf(seat) === id),
  })).filter((group) => group.seats.length > 0);
  const vacant = props.gaps ? 0 : state.room.vacant;
  return (
    <div ref={list} className="grid gap-6">
      {groups.map((group, index) => (
        <section key={group.id} aria-label={group.label} className="grid gap-3">
          <h2 className="flex h-6 items-baseline gap-2 text-h3 font-semibold">
            {group.label}
            <span className="text-control font-normal tabular-nums text-muted-foreground">
              {group.seats.length}
            </span>
          </h2>
          <ul className={TILES}>
            {group.seats.map((seat) => (
              <SeatTile key={seat.person.id} {...props} seat={seat} />
            ))}
            {index === 0 && vacant > 0 && <Vacancies amount={vacant} />}
          </ul>
        </section>
      ))}
    </div>
  );
}

export function RoomSeats({
  state,
  ...props
}: SeatsProps & { state: RoomState | undefined }): ReactElement {
  if (!state) return <Waiting />;
  if (state.seats.length === 0)
    return (
      <EmptyState
        className="min-h-100"
        icon={<Armchair />}
        title={copyPt.renewalRoomWithoutStudents}
      />
    );
  return <Groups {...props} state={state} />;
}
