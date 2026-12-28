"use client";
import type { ReactElement } from "react";
import Link from "next/link";
import type { ContinuityKind } from "@lazuli/domain";
import {
  Checkbox,
  Field,
  FieldError,
  Input,
  Label,
  SegmentedControl,
  SegmentedControlItem,
} from "@lazuli/ui";
import copyPt from "../../i18n/pt";
import { formatMessage } from "../../i18n/format-message";
import { formatDateOnlyBR } from "~/lib/format";
import { FORMATION_PATH } from "~/features/class-formation/links";
import { CancelEntry } from "./cancel-entry";
import { chooseClassHref, placementHref } from "./class-links";
import { ClassOptions, roomSchedule, roomStage } from "./class-options";
import {
  openProposal,
  sameClass,
  scheduledMove,
  type Continuity,
  type Study,
} from "./continuity-model";
import { Standing } from "./standing";
import { UndoMove } from "./undo-move";
import type { ClassChoice } from "./use-class-choice";
import styles from "./continuity.module.css";

const KINDS = [
  ["ADVANCE", copyPt.continuityAdvance],
  ["REPEAT", copyPt.continuityRepeats],
  ["TRANSFER", copyPt.continuityOnlyClass],
] as const satisfies readonly (readonly [ContinuityKind, string])[];

export function ClassStepFields({
  data,
  choice,
  termsError,
}: {
  data: Continuity;
  choice: ClassChoice;
  termsError: string | undefined;
}): ReactElement {
  const { study } = choice;
  return (
    <div className={styles.step}>
      {data.studies.length > 1 && study && (
        <SegmentedControl
          size="sm"
          aria-label={copyPt.continuityWhichEnrollment}
          value={study.progressId}
          onValueChange={(value) => {
            if (value) choice.chooseStudy(value);
          }}
        >
          {data.studies.map((row) => (
            <SegmentedControlItem key={row.progressId} value={row.progressId}>
              {row.stage.name}
            </SegmentedControlItem>
          ))}
        </SegmentedControl>
      )}
      {study ? (
        <>
          <Standing study={study} finance={data.finance} />
          {study.move?.scheduled ? (
            <RecordedClass studentId={data.student.id} move={study.move} />
          ) : (
            <>
              <AgreedClass study={study} />
              <NextClassFields choice={choice} study={study} />
            </>
          )}
        </>
      ) : (
        <NoStudy studentId={data.student.id} entry={data.entry} />
      )}
      <RenewalChoice data={data} choice={choice} termsError={termsError} />
    </div>
  );
}

/** What was already confirmed for later, which no enrollment shows until it is published. */
function AgreedClass({ study }: { study: Study }): ReactElement | null {
  const agreed = openProposal(study);
  if (!agreed?.confirmed || !agreed.className) return null;
  return (
    <p className={styles.quiet}>
      {formatMessage(copyPt.formatContinuityAgreedClass, agreed.className, agreed.semester)}{" "}
      <Link className={styles.link} href={placementHref(agreed.placement)}>
        {copyPt.continuityReview}
      </Link>
    </p>
  );
}

function NoStudy({
  studentId,
  entry,
}: {
  studentId: string;
  entry: Continuity["entry"];
}): ReactElement {
  if (!entry)
    return (
      <p className={styles.quiet}>
        {copyPt.continuityNoEnrollment}{" "}
        <Link className={styles.link} href={chooseClassHref(studentId)}>
          {copyPt.chooseStudentClass}
        </Link>
      </p>
    );
  return (
    <section className={styles.standing} aria-label={copyPt.renewalNextRoom}>
      <p className={styles.current}>
        <strong>{entry.stage ?? entry.className}</strong>
        <span>
          {formatMessage(
            copyPt.formatContinuityFrom,
            entry.className,
            formatDateOnlyBR(entry.startsOn),
          )}
        </span>
      </p>
      {entry.placement && (
        <p className={styles.quiet}>
          <Link className={styles.link} href={placementHref(entry.placement)}>
            {copyPt.continuityAnotherInFormation}
          </Link>
        </p>
      )}
      {entry.entryActionId && (
        <CancelEntry
          studentId={studentId}
          actionId={entry.entryActionId}
          className={entry.className}
        />
      )}
    </section>
  );
}

function RecordedClass({
  studentId,
  move,
}: {
  studentId: string;
  move: NonNullable<Study["move"]>;
}): ReactElement {
  return (
    <div className={styles.recorded}>
      <p>
        <strong>{move.stage}</strong>
        <span className={styles.meta}>
          {formatMessage(
            copyPt.formatContinuityFrom,
            move.className,
            formatDateOnlyBR(move.effectiveDate),
          )}
        </span>
      </p>
      <UndoMove studentId={studentId} move={move} label={copyPt.continuityChooseAnother} />
    </div>
  );
}

function NextClassFields({ choice, study }: { choice: ClassChoice; study: Study }): ReactElement {
  const { kind, room, offered } = choice;
  return (
    <div className={styles.next}>
      <SegmentedControl
        size="sm"
        aria-label={copyPt.continuityHow}
        value={kind}
        onValueChange={(value) => {
          const next = KINDS.find(([key]) => key === value);
          if (next) choice.chooseKind(next[0]);
        }}
      >
        {KINDS.map(([key, label]) => (
          <SegmentedControlItem key={key} value={key}>
            {label}
          </SegmentedControlItem>
        ))}
      </SegmentedControl>
      {!offered.suggested && <NoSuggestion kind={kind} study={study} />}
      <ClassOptions key={`${study.progressId}:${kind}`} choice={choice} study={study} />
      {room && !sameClass(study, room) && (
        <Field name="continuity-date" className="max-w-48">
          <Label>{copyPt.continuityStartsOn}</Label>
          <Input
            size="sm"
            type="date"
            min={room.opensOn}
            max={room.semesterEnd}
            value={choice.date}
            invalid={Boolean(choice.errors.date)}
            onChange={(event) => choice.changeDate(event.target.value)}
          />
          {choice.errors.date && <FieldError match>{choice.errors.date}</FieldError>}
        </Field>
      )}
      {room && sameClass(study, room) && (
        <p className={styles.quiet}>{copyPt.continuityStageChangesToday}</p>
      )}
    </div>
  );
}

/** Says there is no class for this stage and where one is opened. */
function NoSuggestion({ kind, study }: { kind: ContinuityKind; study: Study }): ReactElement {
  const stage = kind === "ADVANCE" ? study.nextStage?.name : study.stage.name;
  return (
    <p className={styles.quiet}>
      {stage
        ? formatMessage(copyPt.formatContinuityNoRoom, stage)
        : formatMessage(copyPt.formatContinuityLastStage, study.stage.name)}{" "}
      {stage && (
        <Link className={styles.link} href={FORMATION_PATH} target="_blank">
          {copyPt.continuityOpenFormation}
        </Link>
      )}
    </p>
  );
}

function coverageText(choice: ClassChoice): string {
  const { situation } = choice;
  if (!situation?.lastEnd) return copyPt.noContract;
  const end = formatDateOnlyBR(situation.coveredUntil ?? situation.lastEnd);
  if (situation.status === "COVERED") return formatMessage(copyPt.formatContinuityCovered, end);
  if (!situation.coveredUntil) return formatMessage(copyPt.formatContinuityEnded, end);
  const placed = choice.room ?? choice.entry ?? scheduledMove(choice.study);
  return formatMessage(
    placed ? copyPt.formatContinuityEndsEarly : copyPt.formatContinuityEnds,
    end,
  );
}

function RenewalChoice({
  data,
  choice,
  termsError,
}: {
  data: Continuity;
  choice: ClassChoice;
  termsError: string | undefined;
}): ReactElement | null {
  const { situation } = choice;
  if (!situation) return null;
  const renewable = data.finance?.contracts.filter((contract) => contract.renewable) ?? [];
  const label = situation.renewedId ? copyPt.continuityRenewToo : copyPt.continuityContractToo;
  return (
    <section className={styles.contract} aria-label={copyPt.contract}>
      {situation.renewable && !termsError ? (
        <label className={styles.renew}>
          <Checkbox
            checked={choice.renewing}
            onCheckedChange={(checked) => choice.setRenewing(checked)}
          />
          <span className={styles.optionText}>
            <span className={styles.optionTitle}>{label}</span>
            <span className={styles.meta}>{coverageText(choice)}</span>
          </span>
        </label>
      ) : (
        <p className={styles.quiet}>{termsError ?? coverageText(choice)}</p>
      )}
      {choice.renewing && renewable.length > 1 && (
        <SegmentedControl
          size="sm"
          aria-label={copyPt.continuityWhichContract}
          value={situation.renewedId}
          onValueChange={(value) => {
            if (value) choice.chooseContract(value);
          }}
        >
          {renewable.map((contract) => (
            <SegmentedControlItem key={contract.id} value={contract.id}>
              {formatMessage(
                copyPt.formatContinuityContractUntil,
                formatDateOnlyBR(contract.endsOn ?? undefined),
              )}
            </SegmentedControlItem>
          ))}
        </SegmentedControl>
      )}
    </section>
  );
}

const leavesUncovered = ({ renewing, situation }: ClassChoice): boolean =>
  !renewing && situation !== null && situation.status !== "COVERED";

/** The class part of the review: what happens to the student, in one glance. */
export function ClassReview({ choice }: { choice: ClassChoice }): ReactElement {
  const { study, room } = choice;
  const move = scheduledMove(study);
  const kind = move?.kind ?? choice.kind;
  const summary = classSummary(choice);
  const label = KINDS.find(([key]) => key === kind)?.[1];
  return (
    <div className={styles.review}>
      <p className={styles.current}>
        <strong>{summary.value}</strong>
        {(room ?? move) && <span>{label}</span>}
      </p>
      <p className={styles.quiet}>{summary.detail}</p>
      {choice.returnsFrom && (
        <p className={styles.attention}>
          {formatMessage(copyPt.studentReturnsToActive, choice.returnsFrom)}
        </p>
      )}
      {room?.full && <p className={styles.attention}>{copyPt.continuityFullReview}</p>}
      {leavesUncovered(choice) && <p className={styles.attention}>{coverageText(choice)}</p>}
    </div>
  );
}

type Start = { stage: string | null; className: string; day: string };

const startOf = ({ stage, className, day }: Start): { value: string; detail: string } => ({
  value: stage ?? className,
  detail: formatMessage(copyPt.formatContinuityFrom, className, formatDateOnlyBR(day)),
});

export function classSummary(choice: ClassChoice): { value: string; detail: string } {
  const { study, room, kind, date, entry } = choice;
  const move = scheduledMove(study);
  if (move) return startOf({ ...move, day: move.effectiveDate });
  if (!study && entry) return startOf({ ...entry, day: entry.startsOn });
  if (!study || !room)
    return { value: copyPt.stillNoClass, detail: copyPt.continuityNoClassYetDetail };
  return {
    value: roomStage(study, { kind, room }),
    detail: formatMessage(
      copyPt.formatContinuityFrom,
      roomSchedule(room),
      formatDateOnlyBR(date || undefined),
    ),
  };
}
