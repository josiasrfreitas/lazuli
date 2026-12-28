import type { ReactElement, ReactNode } from "react";

import { Button, cn } from "@lazuli/ui";

import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import { useDecide } from "./commands";
import { FinishChoice } from "./finish-choice";
import {
  mayConfirm,
  mayMove,
  mayUnconfirm,
  occupancy,
  roomsFor,
  roomSchedule,
  roomTitle,
  type Board,
  type Person,
  type PersonDetail,
} from "./model";

/**
 * What can be done with this person, the main thing last. `extra` holds the actions of other
 * steps (exit, risk), which sit before the main one.
 */
type Props = {
  person: Person;
  semesterId: string;
  /** The class of the next semester that confirming accepts. */
  room?: string | undefined;
  extra?: ReactNode;
  /** Going to the next person of the list, when there is one. */
  next?: (() => void) | undefined;
};

const mayUndoExit = (person: Person): boolean =>
  person.exitFlow === "central" && (person.exit !== null || person.finishing === "done");
const mayDecideEnd = (person: Person): boolean =>
  person.exitFlow === "central" && person.finishing === "open" && !person.exit;

/** Going back on a confirmation or on an exit, each through its own command. */
function Undoing({ person, semesterId }: Props): ReactElement {
  const { run, busy } = useDecide(semesterId);
  const selection = [{ id: person.id, version: person.version }];
  return (
    <>
      {mayUndoExit(person) && (
        <Button
          disabled={busy}
          onClick={() => void run({ action: "undoExit", selection }, copyPt.renewalActUnleft)}
          size="sm"
          variant="secondary"
        >
          {person.exit ? copyPt.renewalUndoExit : copyPt.renewalUndoFinish}
        </Button>
      )}
      {mayUnconfirm(person) && (
        <Button
          disabled={busy}
          onClick={() => void run({ action: "unconfirm", selection }, copyPt.renewalActUnconfirmed)}
          size="sm"
          variant="ghost"
        >
          {copyPt.renewalUndoConfirm}
        </Button>
      )}
    </>
  );
}

/** The main thing: confirming, or going on to the next person once there is nothing to confirm. */
function Main({ person, semesterId, room, next }: Props): ReactElement | null {
  const { run, busy } = useDecide(semesterId);
  const selection = [{ id: person.id, version: person.version }];
  if (mayConfirm(person))
    return (
      <Button
        disabled={busy}
        onClick={() =>
          void run({ action: "confirm", selection }, formatMessage(copyPt.renewalOneConfirmed, 1))
        }
        size="sm"
      >
        {room ? formatMessage(copyPt.formatConfirmIn, room) : copyPt.confirm}
      </Button>
    );
  if (!next) return null;
  return (
    <Button onClick={next} size="sm" variant={person.confirmation ? "primary" : "secondary"}>
      {copyPt.renewalNextPerson}
    </Button>
  );
}

/**
 * What can be done with this person, the main thing last. `extra` holds the actions of other
 * steps (exit, risk), which sit before the main one.
 */
export function PersonActions(props: Props): ReactElement {
  const { person, semesterId, extra } = props;
  return (
    <>
      {extra}
      {mayDecideEnd(person) && <FinishChoice person={person} semesterId={semesterId} />}
      <Undoing {...props} />
      <Main {...props} />
    </>
  );
}

type Stage = PersonDetail["stages"][number];

/** The stages of their track, or of every track for who comes in without one. */
export function stageChoices(
  stages: readonly Stage[],
  trackId: string | null,
): { track: string; stages: Stage[] }[] {
  const groups = new Map<string, { track: string; stages: Stage[] }>();
  for (const stage of stages) {
    if (trackId && stage.trackId !== trackId) continue;
    const group = groups.get(stage.trackId) ?? { track: stage.track.name, stages: [] };
    group.stages.push(stage);
    groups.set(stage.trackId, group);
  }
  return [...groups.values()];
}

/** At the end of the track the question is what comes next, not the stage. */
export const mayChooseStage = (person: Pick<Person, "stageId" | "lastStage">): boolean =>
  !person.stageId && !person.lastStage;

/** Without a stage no room can be offered, so the stage is the question. */
function ChooseStage({
  person,
  stages,
  semesterId,
}: {
  person: Person;
  stages: readonly Stage[];
  semesterId: string;
}): ReactElement {
  const { run, busy } = useDecide(semesterId);
  const groups = stageChoices(stages, person.trackId);
  return (
    <section className="lz-arrive grid content-start gap-3 rounded-lg bg-card p-4">
      <h2 className="text-h3 font-semibold">{copyPt.renewalDefineStage}</h2>
      {groups.map((group) => (
        <div key={group.track} className="grid grid-cols-2 gap-2">
          {groups.length > 1 && (
            <h3 className="col-span-2 text-caption text-muted-foreground">{group.track}</h3>
          )}
          {group.stages.map((stage) => (
            <Button
              key={stage.id}
              className="px-2"
              disabled={busy}
              onClick={() =>
                void run(
                  {
                    action: "stage",
                    stageId: stage.id,
                    selection: [{ id: person.id, version: person.version }],
                  },
                  copyPt.setStage,
                )
              }
              size="sm"
              title={stage.track.name}
              variant="secondary"
            >
              <span className="truncate">{stage.name}</span>
            </Button>
          ))}
        </div>
      ))}
    </section>
  );
}

/** Other rooms of the same stage: changing room is one click, beside the room they are in. */
export function OtherRooms({
  person,
  board,
  detail,
  semesterId,
}: {
  person: Person;
  board: Board;
  detail: PersonDetail | undefined;
  semesterId: string;
}): ReactElement | null {
  const { run, busy } = useDecide(semesterId);
  if (person.publishedAt || person.exit || person.finishing) return null;
  if (!person.stageId)
    return detail && mayChooseStage(person) ? (
      <ChooseStage person={person} semesterId={semesterId} stages={detail.stages} />
    ) : null;
  if (!mayMove(person)) return null;
  const waiting = person.roomId === null;
  const options = roomsFor(board.rooms, { person });
  return (
    <section className="lz-arrive grid content-start gap-2 rounded-lg bg-card p-4">
      <h2 className="text-h3 font-semibold">
        {waiting ? copyPt.chooseClass : copyPt.renewalChangeRoom}
      </h2>
      {options.length === 0 ? (
        <p className="flex min-h-12 items-center text-control text-muted-foreground">
          {copyPt.renewalNoOtherRoom}
        </p>
      ) : (
        <ul className="grid">
          {options.map((room, index) => (
            <li key={room.id} className="lz-arrive flex h-12 items-center gap-2">
              <span className="grid min-w-0 flex-1">
                <span className="truncate text-control">{roomSchedule(room)}</span>
                <span
                  className={cn(
                    "text-caption tabular-nums",
                    room.vacant > 0 ? "text-muted-foreground" : "text-warning",
                  )}
                >
                  {occupancy(room, 1)}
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
                      selection: [{ id: person.id, version: person.version }],
                    },
                    formatMessage(copyPt.formatIn, roomTitle(room)),
                  )
                }
                size="sm"
                variant={waiting && index === 0 ? "primary" : "secondary"}
              >
                {waiting ? copyPt.renewalFitIn : copyPt.move}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
