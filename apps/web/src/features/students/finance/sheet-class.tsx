"use client";
import { useEffect, type ReactElement } from "react";
import Link from "next/link";
import { Badge, Button, InlineSkeleton, Switch } from "@lazuli/ui";
import { CONTINUITY_KINDS, type ContinuityKind } from "@lazuli/domain";
import { addMonths, type ClassStay } from "@lazuli/domain/student-ledger";
import { FORMATION_PATH } from "~/features/class-formation/links";
import { offeredClasses, sameClass, type Study } from "~/features/continuity/continuity-model";
import { formatDateOnlyBR as date } from "~/lib/format";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { choose, roomDetail, standingText, suggested, useGoing, type GoingOn } from "./going";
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
    if (data) setState((now) => (now.classes.length > 0 ? now : suggested(data, now)));
  }, [data, setState]);
  if (going.loading) return <LoadingClass />;
  if (!study)
    return (
      <>
        {going.failed ? (
          <p className={styles.quiet}>
            {copyPt.ledgerGoingFailed}{" "}
            <button className={styles.again} onClick={going.retry} type="button">
              {copyPt.ledgerTryAgain}
            </button>
          </p>
        ) : null}
        <Classes setState={setState} start={period.start} state={state} />
      </>
    );
  const settled = study.move?.scheduled ? study.move : null;
  const on = settled !== null || state.classes.length > 0;
  const { kind, offered } = going;
  const first = offered.suggested ?? offered.classes[0] ?? null;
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
        <span>{copyPt.ledgerClass}</span>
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
    const { suggested: best } = offeredClasses(from, { kind: next, classes: data?.classes ?? [] });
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
          <Pick
            label={copyPt.ledgerClass}
            onChange={(key) => {
              const next = offered.classes.find((item) => item.key === key) ?? null;
              setState((now) => choose(now, study, { kind, room: next, today, byHand: true }));
            }}
            options={[
              { id: "", label: copyPt.stillNoClass },
              ...offered.classes.map((item) => ({
                id: item.key,
                label: `${item.name} · ${roomDetail(item, offered.suggested)}`,
                short: item.name,
              })),
            ]}
            value={room?.key ?? ""}
          />
          <DateBox
            disabled={!stay || same}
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
      {room ? <p className={styles.quiet}>{roomDetail(room, offered.suggested)}</p> : null}
      {wrong ? (
        <p className={styles.quiet} data-wrong role="alert">
          {formatMessage(copyPt.ledgerRoomOutside, date(wrong.opensOn), date(wrong.closesOn))}
        </p>
      ) : null}
      {!wrong && stay && !same && (stay.from < period.start || stay.from > period.end) ? (
        <p className={styles.quiet} data-warn role="status">
          {formatMessage(copyPt.ledgerClassOutsidePeriod, date(period.start), date(period.end))}
        </p>
      ) : null}
      {same ? <p className={styles.quiet}>{copyPt.continuityStageChangesToday}</p> : null}
      {offered.suggested ? null : (
        <p className={styles.quiet}>
          {stage
            ? formatMessage(copyPt.formatContinuityNoRoom, stage)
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

/** Takes the room the answer will, so nothing below it moves. */
function LoadingClass(): ReactElement {
  return (
    <section aria-busy className={styles.extra}>
      <label>
        <Switch checked={false} disabled />
        <span>{copyPt.ledgerClass}</span>
      </label>
      <InlineSkeleton className="h-5 w-64" shape="block" />
      <InlineSkeleton className="h-(--lz-control-sm) w-full" shape="block" />
      <InlineSkeleton className="h-(--lz-control-sm) w-full" shape="block" />
    </section>
  );
}

/** One enrollment, as many classes as it takes. Each one starts on a day; the money does not move. */
export function Classes({ state, setState, start }: Part & { start: string }): ReactElement {
  const { classes: options } = useLedger();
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
        <span>{copyPt.ledgerClass}</span>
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
          <Pick
            label={copyPt.ledgerClass}
            onChange={(classId) => {
              const name = options.find(({ id }) => id === classId)?.name ?? stay.name;
              set(
                state.classes.map((item) =>
                  item.id === stay.id ? { ...item, classId, name } : item,
                ),
              );
            }}
            options={[
              { id: "", label: copyPt.ledgerNoRoomYet },
              ...options.map((item) => ({ id: item.id, label: item.name })),
            ]}
            value={stay.classId}
          />
          <DateBox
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
        </div>
      ))}
    </section>
  );
}
