"use client";

import type { ReactElement } from "react";

import { X } from "lucide-react";

import { Button, Checkbox, cn } from "@lazuli/ui";

import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import { counted, roomSchedule, roomTitle, type RoomState } from "./model";
import type { Review } from "./review";
import { sectionsOf } from "./review-sections";

/** Rooms the team ticked on the Central, to confirm them together in one review. */
export type RoomChoice = {
  picked: readonly string[];
  toggle: (id: string, on: boolean) => void;
  review: (review: Review) => void;
};

/** Who the review would confirm here: what the server already marks as ready to confirm. */
export const readyIn = (state: RoomState): number =>
  sectionsOf(state.seats.map(({ person }) => person)).ready.length;

export function ConfirmRoom({
  state,
  onReview,
  quiet = false,
  second = false,
}: {
  state: RoomState;
  onReview: (review: Review) => void;
  quiet?: boolean;
  /** Something else is the main action now. */
  second?: boolean;
}): ReactElement | null {
  const ready = readyIn(state);
  if (ready === 0) return null;
  return (
    <Button
      className={cn("lz-arrive tabular-nums", quiet ? "ml-auto" : "min-w-32")}
      onClick={() =>
        onReview({ title: roomTitle(state.room), roomIds: [state.room.id], only: "confirm" })
      }
      size="sm"
      variant={quiet || second ? "secondary" : "primary"}
    >
      {formatMessage(copyPt.renewalConfirmPerson, ready)}
    </Button>
  );
}

export function RoomCheck({
  state,
  choice,
}: {
  state: RoomState;
  choice: RoomChoice;
}): ReactElement {
  return (
    <Checkbox
      aria-label={`${copyPt.chooseClass}: ${roomTitle(state.room)}, ${roomSchedule(state.room)}`}
      checked={choice.picked.includes(state.room.id)}
      onCheckedChange={(on) => choice.toggle(state.room.id, on)}
    />
  );
}

/** The ticked rooms, in the school's actions: how many, and one review for all of them. */
export function ChosenRooms({
  states,
  choice,
  clear,
}: {
  states: readonly RoomState[];
  choice: RoomChoice;
  clear: () => void;
}): ReactElement | null {
  const rooms = states.filter(({ room }) => choice.picked.includes(room.id));
  if (rooms.length === 0) return null;
  const ready = rooms.reduce((sum, state) => sum + readyIn(state), 0);
  const title = counted(rooms.length, [copyPt.value1Class, copyPt.formatClasses]);
  return (
    <>
      <Button className="lz-arrive tabular-nums" onClick={clear} size="sm" variant="ghost">
        {title}
        <X aria-label={copyPt.clearSelection} />
      </Button>
      <Button
        className="lz-arrive min-w-32 tabular-nums"
        disabled={ready === 0}
        onClick={() =>
          choice.review({ title, roomIds: rooms.map(({ room }) => room.id), only: "confirm" })
        }
        size="sm"
      >
        {formatMessage(copyPt.renewalConfirmPerson, ready)}
      </Button>
    </>
  );
}
