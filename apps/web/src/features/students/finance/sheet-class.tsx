"use client";
import { useEffect, type ReactElement } from "react";
import Link from "next/link";
import { Badge, Button, InlineSkeleton, Switch } from "@lazuli/ui";
import { CONTINUITY_KINDS, type ContinuityKind } from "@lazuli/domain";
import { addMonths, stayOutside, type ClassStay } from "@lazuli/domain/student-ledger";
import { FORMATION_PATH } from "~/features/class-formation/links";
import { sameClass, type Study } from "~/features/continuity/continuity-model";
import { formatDateOnlyBR as date } from "~/lib/format";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import {
  choose,
  inPeriod,
  offeredIn,
  roomDetail,
  standingText,
  suggested,
  useGoing,
  type GoingOn,
} from "./going";
import { ClassPick, asOption, useRooms } from "./class-pick";
import { useBooks } from "./books";
import { Choice, DateBox, Pick } from "./inputs";
import type { Part } from "./sheet-parts";
import { firstDayIn, goingTo, outsideRoom } from "./sheet-state";
import { useLedger } from "./store";
import styles from "./sheet.module.css";

type NextRoom = NonNullable<GoingOn["room"]>;
type Period = { start: string; end: string };
const SEMESTER = 6;
const KIND_LABEL: Record<ContinuityKind, string> = {
  ADVANCE: copyPt.continuityAdvance,
  REPEAT: copyPt.continuityRepeats,
  TRANSFER: copyPt.continuityOnlyClass,
};

/** The one suggested, else the first of the period. */
const firstRoom = ({ offered }: GoingOn, period: Period): NextRoom | null =>
  offered.suggested ?? offered.classes.find((item) => inPeriod(item, period)) ?? null;

const settledIn = ({ move }: Study): Study["move"] => (move?.scheduled ? move : null);

/** The next class of a renewal, from where the student stands to the seats there are. */
export function NextClass({ state, setState, period }: Part & { period: Period }): ReactElement {
  const going = useGoing(state, true);
  const { data, study } = going;
  const { today } = useLedger();
  useEffect(() => {
    // It answers late, so it only fills what nobody answered yet.
    if (data) setState((now) => suggested(data, now));
    // Another period may ask for another class.
  }, [data, period.start, period.end, setState]);
  if (going.loading) return <LoadingClass />;
  if (!study)
    return (
      <>
        {going.failed ? <GoingFailed retry={going.retry} /> : null}
        <Classes period={period} setState={setState} state={state} />
      </>
    );
  const settled = settledIn(study);
  const on = settled !== null || state.classes.length > 0;
  const { kind } = going;
  const first = firstRoom(going, period);
  return (
    <section className={styles.extra}>
      <label>
        <Switch
          checked={on}
          disabled={settled !== null || (!on && first === null)}
          onCheckedChange={(next) =>
            setState((now) =>
              choose(now, { study, kind, room: next ? first : null, today, byHand: true }),
            )
          }
        />
        <span>{copyPt.class}</span>
        {on ? null : <small className={styles.quiet}>{copyPt.ledgerStaysPending}</small>}
      </label>
      <Standing study={study} />
      {settled ? (
        <p className={styles.quiet}>
          {formatMessage(copyPt.ledgerGoesAlready, settled.className, date(settled.effectiveDate))}
        </p>
      ) : (
        <ChooseRoom {...{ going, period, setState, state, study }} />
      )}
    </section>
  );
}

function GoingFailed({ retry }: { retry: () => void }): ReactElement {
  return (
    <p className={styles.quiet}>
      {copyPt.ledgerGoingFailed}{" "}
      <button className={styles.again} onClick={retry} type="button">
        {copyPt.tryAgain}
      </button>
    </p>
  );
}

function Standing({ study }: { study: Study }): ReactElement {
  return (
    <p className={styles.standing}>
      <span>{standingText(study)}</span>
      {study.signals.map((signal) => (
        <Badge key={signal} variant="warning">
          {signal}
        </Badge>
      ))}
    </p>
  );
}

type Rooming = Part & { going: GoingOn; study: Study; period: Period };
function ChooseRoom(props: Rooming): ReactElement {
  const { going, study, setState, period } = props;
  const { data, kind, offered } = going;
  const { today } = useLedger();
  const studies = data?.studies ?? [];
  const goOn = (next: ContinuityKind, from: Study): void => {
    const classes = data?.classes ?? [];
    const { suggested: room } = offeredIn(from, { period, kind: next, classes });
    setState((now) => choose(now, { study: from, kind: next, room, today, byHand: true }));
  };
  return (
    <>
      {studies.length > 1 ? (
        <Choice
          hidden
          label={copyPt.continuityWhichEnrollment}
          onChange={(id) => {
            const other = studies.find(({ progressId }) => progressId === id);
            if (other) goOn(kind, other);
          }}
          options={studies.map((item) => ({ id: item.progressId, label: item.stage.name }))}
          value={study.progressId}
        />
      ) : null}
      <Choice
        hidden
        label={copyPt.ledgerHowGoesOn}
        onChange={(next) => goOn(next, study)}
        options={CONTINUITY_KINDS.map((id) => ({ id, label: KIND_LABEL[id] }))}
        value={kind}
      />
      {offered.classes.length > 0 ? <RoomFields {...props} /> : null}
      <RoomNotes {...props} />
      {offered.suggested ? null : <NoRoom kind={kind} study={study} />}
    </>
  );
}

/** The class and the first day in it. */
function RoomFields({
  going: { kind, offered, room },
  study,
  state,
  setState,
  period,
}: Rooming): ReactElement {
  const { today } = useLedger();
  const [stay] = state.classes;
  const same = room !== null && sameClass(study, room);
  return (
    <div className={styles.stay}>
      <ClassPick
        none={copyPt.stillNoClass}
        onChange={(key) => {
          const next = offered.classes.find((item) => item.key === key) ?? null;
          setState((now) => choose(now, { study, kind, room: next, today, byHand: true }));
        }}
        options={offered.classes.map((item) => asOption(item))}
        suggested={offered.suggested?.key ?? null}
        value={room?.key ?? ""}
      />
      <DateBox
        disabled={!stay || same}
        {...(stay && { id: entryId(stay) })}
        label={copyPt.ledgerInClassSince}
        onCommit={(from) =>
          setState((now) =>
            now.going && room
              ? goingTo(now, {
                  going: now.going,
                  name: room.name,
                  from: from || firstDayIn(room, period.start),
                  byHand: true,
                })
              : now,
          )
        }
        value={stay?.from ?? ""}
      />
    </div>
  );
}

/** What the class chosen is, and what does not fit in it. */
function RoomNotes({
  going: { offered, room },
  study,
  state,
  setState,
  period,
}: Rooming): ReactElement {
  const wrong = outsideRoom(state);
  const [stay] = state.classes;
  const same = room !== null && sameClass(study, room);
  return (
    <>
      {room ? (
        <p className={`${styles.quiet} ${styles.whole}`}>
          {roomDetail(room, offered.suggested).map((part) => (
            <span key={part}>{part}</span>
          ))}
        </p>
      ) : null}
      {wrong ? (
        <p className={styles.quiet} data-wrong role="alert">
          {formatMessage(copyPt.ledgerRoomOutside, date(wrong.opensOn), date(wrong.closesOn))}
        </p>
      ) : null}
      {!wrong && stay && !same ? (
        <Outside closesOn={room?.semesterEnd} {...{ period, setState, stay }} />
      ) : null}
      {same ? <p className={styles.quiet}>{copyPt.continuityStageChangesToday}</p> : null}
    </>
  );
}

/** No class of the period takes the student. */
function NoRoom({ kind, study }: { kind: ContinuityKind; study: Study }): ReactElement {
  const stage = kind === "ADVANCE" ? study.nextStage?.name : study.stage.name;
  return (
    <p className={styles.quiet}>
      {stage
        ? formatMessage(copyPt.ledgerNoRoomInPeriod, stage)
        : formatMessage(copyPt.formatContinuityLastStage, study.stage.name)}{" "}
      {stage ? (
        <Link className={styles.again} href={FORMATION_PATH} target="_blank">
          {copyPt.continuityOpenFormation}
        </Link>
      ) : null}
    </p>
  );
}

const entryId = ({ id }: ClassStay): string => `entrada-${id}`;
/** A class entered before or after the enrollment, with both ways out one press away. */
function Outside({
  stay,
  period,
  closesOn,
  setState,
}: Pick<Part, "setState"> & {
  stay: ClassStay;
  period: Period;
  closesOn: string | null | undefined;
}): ReactElement | null {
  const outside = stayOutside(stay, period);
  if (!outside) return null;
  const { start, end } = outside.extend;
  // The enrollment goes to the end of the class, when that day is known.
  const last = end && closesOn && closesOn > end ? closesOn : end;
  return (
    <p className={`${styles.quiet} ${styles.outside}`} data-wrong role="alert">
      {outside.message}{" "}
      <button
        className={styles.again}
        onClick={() =>
          setState((now) => ({ ...now, ...(start && { start }), ...(last && { end: last }) }))
        }
        type="button"
      >
        {copyPt.ledgerExtendPeriod}
      </button>{" "}
      <button
        className={styles.again}
        onClick={() => document.querySelector<HTMLElement>(`#${entryId(stay)}`)?.focus()}
        type="button"
      >
        {copyPt.ledgerFixEntry}
      </button>
    </p>
  );
}

/** Takes the room the answer will, so nothing below it moves. */
function LoadingClass(): ReactElement {
  return (
    <section aria-busy className={styles.extra}>
      <label>
        <Switch checked={false} disabled />
        <span>{copyPt.class}</span>
      </label>
      <InlineSkeleton className="h-5 w-64" shape="block" />
      <InlineSkeleton className="h-(--lz-control-sm) w-full" shape="block" />
      <InlineSkeleton className="h-(--lz-control-sm) w-full" shape="block" />
    </section>
  );
}

/** A personalized class follows the stage of each student, so it is said here. */
export function StageOf({
  value,
  onChange,
}: {
  value: string;
  onChange: (stageId: string) => void;
}): ReactElement {
  const books = useBooks(true);
  return (
    <Pick
      label={copyPt.stage}
      onChange={onChange}
      options={[
        { id: "", label: copyPt.ledgerWhichStage },
        ...books.find("").map(({ id, label }) => ({ id, label })),
      ]}
      value={value}
    />
  );
}

/** The class is chosen, never guessed: until then it counts as pending. */
const stayFrom = (from: string): ClassStay => ({
  id: crypto.randomUUID(),
  classId: "",
  name: "",
  from,
  to: null,
});

/** One enrollment, as many classes as it takes. Each one starts on a day; the money does not move. */
export function Classes({ state, setState, period }: Part & { period: Period }): ReactElement {
  const { start } = period;
  const options = useRooms(period);
  const set = (classes: ClassStay[]): void => setState((now) => ({ ...now, classes }));
  const on = state.classes.length > 0;
  return (
    <section className={styles.extra} data-swap>
      <label>
        <Switch
          checked={on}
          disabled={options.length === 0}
          onCheckedChange={(next) => set(next ? [stayFrom(start)] : [])}
        />
        <span>{copyPt.class}</span>
        {state.classes.some(({ classId }) => classId) ? null : (
          <small className={styles.quiet}>{copyPt.ledgerStaysPending}</small>
        )}
      </label>
      {on ? (
        <Button
          onClick={() =>
            set([
              ...state.classes,
              stayFrom(addMonths(state.classes.at(-1)?.from ?? start, SEMESTER)),
            ])
          }
          size="sm"
          type="button"
          variant="secondary"
        >
          {copyPt.ledgerSwapMidway}
        </Button>
      ) : null}
      {state.classes.map((stay) => (
        <StayRow key={stay.id} {...{ options, period, setState, state, stay }} />
      ))}
    </section>
  );
}

/** One class and the day the student entered it. */
function StayRow({
  stay,
  options,
  state,
  setState,
  period,
}: Part & {
  stay: ClassStay;
  options: ReturnType<typeof useRooms>;
  period: Period;
}): ReactElement {
  const chosen = (classId: string): void => {
    const next = options.find(({ key }) => key === classId);
    const name = next?.name ?? stay.name;
    const { [stay.id]: _was, ...stages } = state.stages;
    const custom = next?.room?.scheduleType === "PERSONALIZED";
    setState((now) => ({
      ...now,
      classes: now.classes.map((item) => (item.id === stay.id ? { ...item, classId, name } : item)),
      stages: custom ? { ...stages, [stay.id]: "" } : stages,
    }));
  };
  return (
    <div className={styles.stay} data-enter>
      <ClassPick onChange={chosen} options={options} value={stay.classId} />
      <DateBox
        id={entryId(stay)}
        label={copyPt.ledgerInClassSince}
        onCommit={(from) => {
          const entered = { ...stay, from: from || period.start };
          const classes = state.classes.map((item) => (item.id === stay.id ? entered : item));
          setState((now) => ({ ...now, classes }));
        }}
        value={stay.from}
      />
      {stay.id in state.stages ? (
        <StageOf
          onChange={(stageId) =>
            setState((now) => ({ ...now, stages: { ...now.stages, [stay.id]: stageId } }))
          }
          value={state.stages[stay.id] ?? ""}
        />
      ) : null}
      {stay.classId ? (
        <Outside
          closesOn={options.find(({ key }) => key === stay.classId)?.room?.semesterEnd}
          {...{ period, setState, stay }}
        />
      ) : null}
    </div>
  );
}
