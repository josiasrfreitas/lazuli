import type { ReactElement } from "react";

import { Check } from "lucide-react";

import { Badge, Button, cn, InlineSkeleton } from "@lazuli/ui";

import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import { IntentLink } from "~/components/intent-link";
import { DROP, LIFTED } from "./drag-marks";
import { personHref, roomHref, type Place } from "./location";
import { useMemory } from "./memory";
import {
  casesUnder,
  mayMove,
  gapsNote,
  isLate,
  roomSchedule,
  roomTitle,
  seatNote,
  type RoomState,
  type Seat,
} from "./model";
import { SeatFace, useOpenPerson } from "./seat";
import { Seats } from "./seats";

const LISTED = 4;

export function Case({
  seat,
  note,
  href,
  semesterId,
}: {
  seat: Seat;
  note: string;
  href: string;
  semesterId: string;
}): ReactElement {
  const { person } = seat;
  const open = useOpenPerson(semesterId);
  return (
    <li
      className={cn("flex h-11 items-center gap-3", LIFTED)}
      data-drag={mayMove(person) ? person.id : undefined}
      data-flip={person.id}
    >
      <SeatFace seat={seat} />
      <div className="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)] justify-items-start">
        <Button
          className="min-h-0 max-w-full text-foreground"
          data-focus={person.id}
          nativeButton={false}
          render={<IntentLink {...open(person.id)} href={href} />}
          size="inline"
          title={person.name}
          variant="link"
        >
          <span className="truncate" translate="no">
            {person.name}
          </span>
        </Button>
        <span className="max-w-full truncate text-caption text-muted-foreground" title={note}>
          {note}
        </span>
      </div>
    </li>
  );
}

type CardProps = { state: RoomState; place: Place; semesterId: string };

/** The people a filter is about, with their reason, without opening the room. */
function Cases({ cases, state, place, semesterId }: CardProps & { cases: Seat[] }): ReactElement {
  const rest = cases.length - LISTED;
  return (
    <ul className="lz-arrive my-2.5 grid content-start gap-1">
      {cases.slice(0, LISTED).map((seat) => (
        <Case
          key={seat.person.id}
          href={personHref(seat.person.id, { ...place, list: "casos" })}
          note={place.filter === "faltando" ? gapsNote(seat.person) : seatNote(seat)}
          seat={seat}
          semesterId={semesterId}
        />
      ))}
      {rest > 0 && (
        <li>
          <Button
            nativeButton={false}
            render={<IntentLink href={roomHref(state.room.id, place)} />}
            size="inline"
            variant="link"
          >
            {formatMessage(copyPt.renewalMore, rest)}
          </Button>
        </li>
      )}
    </ul>
  );
}

function Signs({ state }: { state: RoomState }): ReactElement {
  const risk = state.seats.filter(({ kind }) => kind === "risk").length;
  const late = state.seats.filter(({ person }) => isLate(person)).length;
  return (
    <>
      {risk > 0 && (
        <Badge variant="warning">{formatMessage(copyPt.renewalAmountAtRisk, risk)}</Badge>
      )}
      <Shortage state={state} />
      {late > 0 && <Badge variant="info">{formatMessage(copyPt.renewalAmountLate, late)}</Badge>}
      {state.ready && <Ready />}
    </>
  );
}

export function Shortage({ state }: { state: RoomState }): ReactElement | null {
  if (state.short === 0) return null;
  return (
    <Badge className="lz-arrive" variant="destructive">
      {state.room.taken === 0
        ? copyPt.renewalNoStudents
        : formatMessage(copyPt.formatPayMissing, state.short)}
    </Badge>
  );
}
export function Ready(): ReactElement {
  return (
    <Badge className="lz-arrive ml-auto" variant="success">
      <Check aria-hidden="true" className="mr-1 size-3" />
      {copyPt.renewalReady}
    </Badge>
  );
}

export const CARD = "grid min-h-60 grid-rows-[auto_1fr_auto] rounded-lg bg-card p-4";

function RoomName({ state: { room }, place }: CardProps): ReactElement {
  const { opened } = useMemory();
  return (
    <Button
      className="min-h-0 max-w-full text-foreground"
      data-focus={room.id}
      nativeButton={false}
      render={
        <IntentLink
          href={roomHref(room.id, place)}
          onClick={() => {
            opened.current = room.id;
          }}
        />
      }
      size="inline"
      variant="link"
    >
      <span className="truncate text-h3">{roomTitle(room)}</span>
    </Button>
  );
}

type LoadingCardProps = Omit<CardProps, "state"> & { state: RoomState | undefined };
function Heading({ state, place, semesterId }: LoadingCardProps): ReactElement {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2">
      <h2 className="col-span-2 flex h-6 min-w-0 items-center">
        {state ? (
          <RoomName place={place} semesterId={semesterId} state={state} />
        ) : (
          <InlineSkeleton className="h-4 w-28" shape="block" />
        )}
      </h2>
      <p className="h-5 truncate text-caption text-muted-foreground">
        {state ? roomSchedule(state.room) : <InlineSkeleton className="w-36" />}
      </p>
      <p className="h-5 text-right text-caption tabular-nums text-muted-foreground">
        {state ? (
          <span key={state.room.taken} className="lz-arrive">
            {state.room.taken}/{state.room.capacity}
          </span>
        ) : (
          <InlineSkeleton className="w-8" />
        )}
      </p>
    </div>
  );
}

/** The card keeps its lines while it loads, so nothing moves when the school arrives. */
export function RoomCard({ state, place, semesterId }: LoadingCardProps): ReactElement {
  const cases = state ? casesUnder(place.filter, state.seats) : [];
  return (
    <li
      className={cn(CARD, DROP)}
      data-drop={state?.room.id}
      data-flip={state?.room.id}
      data-room={state?.room.id ?? "loading"}
    >
      <Heading place={place} semesterId={semesterId} state={state} />
      {state && cases.length > 0 ? (
        <Cases cases={cases} place={place} semesterId={semesterId} state={state} />
      ) : (
        <div className="my-2.5">
          <Seats place={place} semesterId={semesterId} state={state} />
        </div>
      )}
      <div className="flex h-8 items-center gap-1.5">
        {state ? <Signs state={state} /> : <InlineSkeleton className="h-5.5 w-20" shape="block" />}
      </div>
    </li>
  );
}
