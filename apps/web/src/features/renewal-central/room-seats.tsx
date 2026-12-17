import { useRef, type ReactElement } from "react";

import { Armchair, Check, Undo2 } from "lucide-react";

import {
  AvatarVacant,
  Button,
  Checkbox,
  cn,
  EmptyState,
  IconAction,
  InlineSkeleton,
  NoteCount,
} from "@lazuli/ui";

import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import { IntentLink } from "~/components/intent-link";
import { useDecide } from "./commands";
import { LIFTED } from "./drag-marks";
import { FinishChoice } from "./finish-choice";
import { personHref, type Place } from "./location";
import {
  gapsNote,
  groupOf,
  GROUPS,
  mayConfirm,
  mayFinish,
  mayMove,
  seatNote,
  type RoomState,
  type Seat,
} from "./model";
import { useReorder } from "./motion";
import { SeatFace, useOpenPerson } from "./seat";

const SKELETON_SEATS = 12;
const TILE = "flex min-h-24 items-center gap-4 rounded-md p-3";
const TILES = "grid gap-3 sm:grid-cols-2 xl:grid-cols-3";

type SeatsProps = {
  place: Place;
  semesterId: string;
  gaps: boolean;
  picked: readonly string[];
  onPick: (id: string, on: boolean) => void;
};

/** The one thing a seat asks for, beside it, so a room is settled without opening anyone. */
function QuickAction({
  seat,
  semesterId,
}: {
  seat: Seat;
  semesterId: string;
}): ReactElement | null {
  const { person, kind } = seat;
  const { run, busy } = useDecide(semesterId);
  const selection = [{ id: person.id, version: person.version }];
  if (mayFinish(person)) return <FinishChoice compact person={person} semesterId={semesterId} />;
  if (kind === "risk" && mayConfirm(person))
    return (
      <IconAction
        disabled={busy}
        hint={copyPt.confirm}
        icon={<Check aria-hidden="true" />}
        label={formatMessage(copyPt.renewalConfirmPerson, person.name)}
        onClick={() =>
          void run({ action: "confirm", selection }, formatMessage(copyPt.renewalOneConfirmed, 1))
        }
        variant="secondary"
      />
    );
  if ((kind === "leaving" || kind === "finished") && person.exitFlow === "central")
    return (
      <IconAction
        disabled={busy}
        hint={copyPt.undo}
        icon={<Undo2 aria-hidden="true" />}
        label={formatMessage(
          kind === "leaving" ? copyPt.renewalUndoExitOf : copyPt.renewalUndoFinishOf,
          person.name,
        )}
        onClick={() => void run({ action: "undoExit", selection }, copyPt.renewalActUnleft)}
        variant="secondary"
      />
    );
  return null;
}

/** The card is as tall as the face: what it has to say sits beside it, never below a void. */
function SeatTile({
  seat,
  place,
  semesterId,
  gaps,
  picked,
  onPick,
}: SeatsProps & { seat: Seat }): ReactElement {
  const { person, kind } = seat;
  const chosen = picked.includes(person.id);
  const open = useOpenPerson(semesterId);
  const note = gaps ? gapsNote(person) : seatNote(seat);
  return (
    <li
      className={cn(
        TILE,
        "bg-background transition-[outline-color,opacity] duration-fast",
        LIFTED,
        chosen ? "outline-2 -outline-offset-2 outline-interactive" : "outline-transparent",
      )}
      data-drag={mayMove(person) ? person.id : undefined}
      data-flip={person.id}
      data-seat={kind}
    >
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
      <div className="flex h-18 flex-col items-end justify-between">
        <Checkbox
          aria-label={formatMessage(copyPt.renewalChoose, person.name)}
          checked={chosen}
          className="mt-0.5"
          onCheckedChange={(on) => onPick(person.id, on)}
        />
        <QuickAction seat={seat} semesterId={semesterId} />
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
