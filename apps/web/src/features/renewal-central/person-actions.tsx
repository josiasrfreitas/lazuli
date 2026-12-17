import type { ReactElement, ReactNode } from "react";

import Link from "next/link";

import { Badge, Button } from "@lazuli/ui";

import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import { formationUrl } from "~/features/class-organization/links";
import { useDecide } from "./commands";
import { FinishChoice } from "./finish-choice";
import {
  mayConfirm,
  mayMove,
  mayUnconfirm,
  roomsFor,
  roomSchedule,
  roomTitle,
  type Board,
  type Person,
  type PersonDetail,
} from "./model";

/** Published, the proposal only changes in the class setup; once it starts, in the enrollment. */
function Elsewhere({
  person,
  semesterId,
}: {
  person: Person;
  semesterId: string;
}): ReactElement | null {
  if (person.exitFlow === "enrollment")
    return (
      <Button
        nativeButton={false}
        render={<Link href={`/alunos/${person.studentId}`} />}
        size="sm"
        variant="secondary"
      >
        {copyPt.renewalExitInEnrollment}
      </Button>
    );
  if (person.exitFlow !== "formation") return null;
  const href = formationUrl({
    semestre: semesterId,
    ...(person.roomId ? { turma: person.roomId } : {}),
  });
  return (
    <>
      <Badge>{copyPt.published}</Badge>
      <Button nativeButton={false} render={<Link href={href} />} size="sm" variant="secondary">
        {copyPt.renewalOpenSetup}
      </Button>
    </>
  );
}

/**
 * What can be done with this person, the main thing last. `extra` holds the actions of other
 * steps (exit, risk), which sit before the main one.
 */
type Props = {
  person: Person;
  semesterId: string;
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
function Main({ person, semesterId, next }: Props): ReactElement | null {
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
        {copyPt.confirm}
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
      <Elsewhere person={person} semesterId={semesterId} />
      {extra}
      {mayDecideEnd(person) && <FinishChoice person={person} semesterId={semesterId} />}
      <Undoing {...props} />
      <Main {...props} />
    </>
  );
}

type Stage = PersonDetail["stages"][number];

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
  const own = stages.filter((stage) => !person.trackId || stage.trackId === person.trackId);
  return (
    <section className="lz-arrive grid content-start gap-3 rounded-lg bg-card p-4">
      <h2 className="text-h3 font-semibold">{copyPt.renewalDefineStage}</h2>
      <div className="grid grid-cols-2 gap-2">
        {own.map((stage) => (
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
  if (person.exitFlow !== "central" || person.exit || person.finishing) return null;
  if (!person.stageId)
    return detail && person.lastStage === false ? (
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
                <span className="text-caption tabular-nums text-muted-foreground">
                  {room.taken}/{room.capacity}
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
