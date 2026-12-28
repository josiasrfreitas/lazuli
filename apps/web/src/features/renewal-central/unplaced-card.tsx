import { useRef, type ReactElement, type ReactNode } from "react";

import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import { personHref, type Place } from "./location";
import { counted, type Seat } from "./model";
import { useReorder } from "./motion";
import { CARD } from "./room-card";
import { SeatLink } from "./seat";
import { LINE, walk } from "./seats";

const SHOWN = 24;

function Faces({
  seats,
  place,
  semesterId,
}: {
  seats: readonly Seat[];
  place: Place;
  semesterId: string;
}): ReactElement {
  const list = useRef<HTMLDivElement>(null);
  const shown = seats.length > SHOWN ? seats.slice(0, SHOWN - 1) : seats;
  useReorder(list, shown.map(({ person }) => person.id).join(","));
  return (
    <div ref={list} aria-label={copyPt.noClass} className={LINE} onKeyDown={walk} role="group">
      {shown.map((seat, index) => (
        <SeatLink
          key={seat.person.id}
          href={personHref(seat.person.id, { ...place, list: "sem-turma" })}
          seat={seat}
          semesterId={semesterId}
          tabIndex={index === 0 ? 0 : -1}
        />
      ))}
      {seats.length > shown.length && (
        <span className="grid size-8 place-items-center text-caption font-semibold tabular-nums text-muted-foreground">
          +{seats.length - shown.length}
        </span>
      )}
    </div>
  );
}

/** The same card of a room, for who is in none. */
export function UnplacedCard({
  seats,
  notPlaced,
  source,
  place,
  semesterId,
  action,
  waiting,
}: {
  seats: readonly Seat[];
  /** Who studies here and has no proposal in this semester. */
  notPlaced: number;
  /** The semester they can be brought from, all at once. */
  source: string | undefined;
  place: Place;
  semesterId: string;
  action: ReactElement;
  /** Who waits for something else, outside the count. */
  waiting?: ReactNode;
}): ReactElement {
  const amount = seats.length + notPlaced;
  return (
    <li className={CARD} data-flip="unplaced" data-unplaced>
      <div>
        <h2 className="flex h-6 items-center text-h3 font-semibold">{copyPt.noClass}</h2>
        <p className="h-5 text-caption text-muted-foreground">
          {amount > 0 && counted(amount, [copyPt.renewalOnePerson, copyPt.renewalManyPeople])}
        </p>
      </div>
      <div className="my-2.5 grid content-start gap-3">
        {seats.length > 0 && <Faces place={place} seats={seats} semesterId={semesterId} />}
        {notPlaced > 0 && (
          <p className="text-control text-muted-foreground">
            {counted(notPlaced, [copyPt.renewalOneNotPlaced, copyPt.renewalManyNotPlaced])}{" "}
            {source && formatMessage(copyPt.renewalPrepareFrom, source)}
          </p>
        )}
        {waiting}
      </div>
      <div className="flex min-h-8 flex-wrap items-center gap-2">{action}</div>
    </li>
  );
}
