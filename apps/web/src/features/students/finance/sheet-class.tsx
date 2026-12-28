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

type Period = { start: string; end: string };
const SEMESTER = 6;
const KIND_LABEL: Record<ContinuityKind, string> = {
  ADVANCE: copyPt.continuityAdvance,
  REPEAT: copyPt.continuityRepeats,
  TRANSFER: copyPt.continuityOnlyClass,
};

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
        {going.failed ? (
          <p className={styles.quiet}>
            {copyPt.ledgerGoingFailed}{" "}
            <button className={styles.again} onClick={going.retry} type="button">
              {copyPt.tryAgain}
            </button>
          </p>
        ) : null}
        <Classes period={period} setState={setState} state={state} />
      </>
    );
  const settled = study.move?.scheduled ? study.move : null;
  const on = settled !== null || state.classes.length > 0;
  const { kind, offered } = going;
  const first = offered.suggested ?? offered.classes.find((item) => inPeriod(item, period)) ?? null;
  return (
    <section className={styles.extra}>
      <label>
        <Switch
          checked={on}
          disabled={settled !== null || (!on && first === null)}
          onCheckedChange={(next) =>
            setState((now) =>
              choose(now, study, { kind, room: next ? first : null, today, byHand: true }),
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

function ChooseRoom({
  going: { data, kind, offered, room },
  study,
  state,
  setState,
  period,
}: Part & { going: GoingOn; study: Study; period: Period }): ReactElement {
  const { today } = useLedger();
  const studies = data?.studies ?? [];
  const stage = kind === "ADVANCE" ? study.nextStage?.name : study.stage.name;
  const wrong = outsideRoom(state);
  const [stay] = state.classes;
  const same = room !== null && sameClass(study, room);
  const goOn = (next: ContinuityKind, from: Study): void => {
    const { suggested: best } = offeredIn(period, from, {
      kind: next,
      classes: data?.classes ?? [],
    });
    setState((now) => choose(now, from, { kind: next, room: best, today, byHand: true }));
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
      {offered.classes.length > 0 ? (
        <div className={styles.stay}>
          <ClassPick
            none={copyPt.stillNoClass}
            onChange={(key) => {
              const next = offered.classes.find((item) => item.key === key) ?? null;
              setState((now) => choose(now, study, { kind, room: next, today, byHand: true }));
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
      ) : null}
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
      {offered.suggested ? null : (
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
      )}
    </>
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

/** One enrollment, as many classes as it takes. Each one starts on a day; the money does not move. */
export function Classes({ state, setState, period }: Part & { period: Period }): ReactElement {
  const { start } = period;
  const options = useRooms(period);
  const set = (classes: ClassStay[]): void => setState((now) => ({ ...now, classes }));
  // The class is chosen, never guessed: until then it counts as pending.
  const stayFrom = (from: string): ClassStay => ({
    id: crypto.randomUUID(),
    classId: "",
    name: "",
    from,
    to: null,
  });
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
          className={styles.swap}
          onClick={() =>
            set([
              ...state.classes,
              stayFrom(addMonths(state.classes.at(-1)?.from ?? start, SEMESTER)),
            ])
          }
          size="sm"
          type="button"
          variant="link"
        >
          {copyPt.ledgerSwapMidway}
        </Button>
      ) : null}
      {state.classes.map((stay) => (
        <div className={styles.stay} data-enter key={stay.id}>
          <ClassPick
            onChange={(classId) => {
              const next = options.find(({ key }) => key === classId);
              const name = next?.name ?? stay.name;
              const { [stay.id]: _was, ...stages } = state.stages;
              const custom = next?.room?.scheduleType === "PERSONALIZED";
              setState((now) => ({
                ...now,
                classes: now.classes.map((item) =>
                  item.id === stay.id ? { ...item, classId, name } : item,
                ),
                stages: custom ? { ...stages, [stay.id]: "" } : stages,
              }));
            }}
            options={options}
            value={stay.classId}
          />
          <DateBox
            id={entryId(stay)}
            label={copyPt.ledgerInClassSince}
            onCommit={(from) =>
              set(
                state.classes.map((item) =>
                  item.id === stay.id ? { ...item, from: from || start } : item,
                ),
              )
            }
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
      ))}
    </section>
  );
}
