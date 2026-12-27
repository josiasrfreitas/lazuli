"use client";
import { useState, type ReactElement, type ReactNode } from "react";
import { continuityStageId } from "@lazuli/domain";
import { Badge, Button } from "@lazuli/ui";
import copyPt from "../../i18n/pt";
import { formatMessage } from "../../i18n/format-message";
import { compactSchedule } from "~/features/class-formation/shared";
import { NO_CLASS, sameClass, type NextClass, type Study } from "./continuity-model";
import type { ClassChoice } from "./use-class-choice";
import styles from "./continuity.module.css";

const FIRST_OPTIONS = 3;

/** What the student will study there: a personalized class has no stage of its own. */
export function roomStage(
  study: Study,
  { kind, room }: { kind: ClassChoice["kind"]; room: NextClass },
): string {
  if (room.scheduleType !== "PERSONALIZED") return room.stage ?? room.name;
  const next = continuityStageId(study.origin, kind) === study.nextStage?.id;
  return (next ? study.nextStage?.name : null) ?? study.stage.name;
}

export function seatsLabel({ taken, capacity, full }: NextClass): string {
  return full
    ? formatMessage(copyPt.formatContinuityFull, taken, capacity)
    : formatMessage(copyPt.formatContinuitySeats, capacity - taken, capacity);
}

export function roomSchedule(room: NextClass): string {
  return [
    room.slots.length > 0 ? compactSchedule(room.slots) : copyPt.continuityNoSchedule,
    room.teacher ?? copyPt.continuityNoTeacher,
  ].join(" · ");
}

function Option({
  value,
  checked,
  choose,
  title,
  detail,
  side,
}: {
  value: string;
  checked: boolean;
  choose: (value: string) => void;
  title: ReactNode;
  detail: string;
  side?: ReactNode;
}): ReactElement {
  return (
    <label data-checked={checked || undefined}>
      <input
        type="radio"
        name="continuity-class"
        value={value}
        checked={checked}
        onChange={() => choose(value)}
      />
      <span className={styles.dot} aria-hidden="true" />
      <span className={styles.optionText}>
        <span className={styles.optionTitle}>{title}</span>
        <span className={styles.meta}>{detail}</span>
      </span>
      {side && <span className={styles.optionSide}>{side}</span>}
    </label>
  );
}

function RoomOption({
  room,
  study,
  choice,
}: {
  room: NextClass;
  study: Study;
  choice: ClassChoice;
}): ReactElement {
  const suggested = choice.offered.suggested?.key === room.key;
  return (
    <Option
      value={room.key}
      checked={choice.room?.key === room.key}
      choose={choice.chooseRoom}
      title={
        <>
          {roomStage(study, { kind: choice.kind, room })}
          {suggested && <Badge variant="info">{copyPt.continuitySuggested}</Badge>}
          {!room.classId && <Badge variant="neutral">{copyPt.continuityPlanned}</Badge>}
        </>
      }
      detail={
        sameClass(study, room)
          ? formatMessage(copyPt.formatContinuitySameClass, roomSchedule(room))
          : roomSchedule(room)
      }
      side={
        <>
          <span>{room.semester}</span>
          <span data-attention={room.full || undefined}>{seatsLabel(room)}</span>
        </>
      }
    />
  );
}

/** The suggestion and its closest alternatives first; the rest one click away. */
function visibleRooms(choice: ClassChoice, all: boolean): NextClass[] {
  const { classes } = choice.offered;
  if (all) return classes;
  const first = classes.slice(0, FIRST_OPTIONS);
  return choice.room && !first.includes(choice.room) ? [choice.room, ...first] : first;
}

export function ClassOptions({
  choice,
  study,
}: {
  choice: ClassChoice;
  study: Study;
}): ReactElement {
  const [all, setAll] = useState(false);
  const { classes } = choice.offered;
  const rooms = visibleRooms(choice, all);
  return (
    <fieldset className={styles.classes} aria-invalid={Boolean(choice.errors.room)}>
      <legend className="sr-only">{copyPt.continuityNextClass}</legend>
      <div className={styles.options}>
        {rooms.map((room) => (
          <RoomOption key={room.key} room={room} study={study} choice={choice} />
        ))}
        <Option
          value={NO_CLASS}
          checked={choice.room === null}
          choose={choice.chooseRoom}
          title={copyPt.continuityNoClassYet}
          detail={copyPt.continuityNoClassYetDetail}
        />
      </div>
      {choice.errors.room && (
        <p role="alert" className={styles.error}>
          {choice.errors.room}
        </p>
      )}
      {!all && classes.length > rooms.length && (
        <Button
          type="button"
          variant="link"
          size="inline"
          className="justify-self-start"
          onClick={() => setAll(true)}
        >
          {formatMessage(copyPt.formatContinuityAllClasses, classes.length)}
        </Button>
      )}
    </fieldset>
  );
}
