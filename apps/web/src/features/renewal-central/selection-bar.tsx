import type { ReactElement, ReactNode } from "react";

import { X } from "lucide-react";

import {
  Button,
  cn,
  FloatingToolbar,
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from "@lazuli/ui";

import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import { useDecide, type Selection } from "./commands";
import {
  counted,
  mayConfirm,
  mayMove,
  mayUnconfirm,
  occupancy,
  roomsFor,
  roomSchedule,
  roomTitle,
  type Person,
  type Room,
} from "./model";

const versions = (people: readonly Person[]): Selection =>
  people.map(({ id, version }) => ({ id, version }));

/** Rooms that take everyone picked: they must share a stage. Those with a seat for each come first. */
function sharedRooms(rooms: readonly Room[], people: readonly Person[]): Room[] {
  const [first] = people;
  if (!first || !people.every((person) => mayMove(person) && person.stageId === first.stageId))
    return [];
  const from = new Set(people.map((person) => person.roomId));
  return roomsFor(rooms, { person: first, amount: people.length }).filter(
    (room) => !from.has(room.id),
  );
}

function MoveButton({
  people,
  rooms,
  semesterId,
  done,
}: {
  people: readonly Person[];
  rooms: readonly Room[];
  semesterId: string;
  done: () => void;
}): ReactElement | null {
  const { run, busy } = useDecide(semesterId);
  const options = sharedRooms(rooms, people);
  if (options.length === 0) return null;
  return (
    <Popover>
      <PopoverTrigger render={<Button size="sm" variant="secondary" />}>
        {copyPt.renewalChangeRoom}
      </PopoverTrigger>
      <PopoverContent className="grid grid-cols-[minmax(0,1fr)] gap-2" side="top">
        <PopoverTitle>{copyPt.renewalChangeTo}</PopoverTitle>
        {options.map((room) => (
          <div key={room.id} className="flex h-12 items-center gap-2">
            <span className="grid min-w-0 flex-1">
              <span className="truncate text-control">{roomSchedule(room)}</span>
              <span
                className={cn(
                  "text-caption tabular-nums",
                  room.vacant >= people.length ? "text-muted-foreground" : "text-warning",
                )}
              >
                {occupancy(room, people.length)}
              </span>
            </span>
            <Button
              aria-label={formatMessage(copyPt.renewalMoveTo, roomSchedule(room))}
              disabled={busy}
              onClick={() =>
                void run(
                  {
                    action: "move",
                    planId: room.id,
                    planVersion: room.version,
                    selection: versions(people),
                  },
                  formatMessage(copyPt.formatIn, roomTitle(room)),
                ).then((changed) => changed && done())
              }
              size="sm"
              variant="secondary"
            >
              {copyPt.move}
            </Button>
          </div>
        ))}
      </PopoverContent>
    </Popover>
  );
}

/**
 * What can be done with everyone picked at once. Each command is one call: all go or none does,
 * and after a refusal the same people stay picked.
 */
export function SelectionBar({
  people,
  rooms,
  semesterId,
  clear,
  confirm,
  extra,
}: {
  people: readonly Person[];
  rooms: readonly Room[];
  semesterId: string;
  clear: () => void;
  /** Overrides the plain confirmation, such as with a review first. */
  confirm?: ((people: readonly Person[]) => void) | undefined;
  extra?: ReactNode;
}): ReactElement {
  const { run, busy } = useDecide(semesterId);
  const confirmable = people.filter((person) => mayConfirm(person));
  const confirmed = people.filter((person) => mayUnconfirm(person));
  return (
    <FloatingToolbar aria-label={copyPt.renewalPicked} className="lz-arrive">
      <Button onClick={clear} size="sm" variant="ghost">
        {counted(people.length, [copyPt.renewalOnePicked, copyPt.renewalManyPicked])}
        <X aria-hidden="true" />
      </Button>
      <MoveButton done={clear} people={people} rooms={rooms} semesterId={semesterId} />
      {extra}
      {confirmed.length > 0 && (
        <Button
          disabled={busy}
          onClick={() =>
            void run(
              { action: "unconfirm", selection: versions(confirmed) },
              copyPt.renewalActUnconfirmed,
            ).then((changed) => changed && clear())
          }
          size="sm"
          variant="secondary"
        >
          {copyPt.renewalUndoConfirm}
        </Button>
      )}
      {confirmable.length > 0 && (
        <Button
          className="tabular-nums"
          disabled={busy}
          onClick={() => {
            if (confirm) {
              confirm(confirmable);
              return;
            }
            void run(
              { action: "confirm", selection: versions(confirmable) },
              counted(confirmable.length, [
                copyPt.renewalOneConfirmed,
                copyPt.renewalManyConfirmed,
              ]),
            ).then((changed) => changed && clear());
          }}
          size="sm"
        >
          {busy ? copyPt.sending : `${copyPt.confirm} ${confirmable.length}`}
        </Button>
      )}
    </FloatingToolbar>
  );
}
