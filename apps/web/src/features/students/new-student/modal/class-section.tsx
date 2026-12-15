"use client";

import {
  Button,
  InlineSkeleton,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  ToastAlert,
} from "@lazuli/ui";
import {
  ArrowUpRight,
  CalendarClock,
  CalendarSearch,
  Check,
  ClipboardCheck,
  Users,
} from "lucide-react";
import Link from "next/link";
import type { ReactElement } from "react";

import { IntakeStageSelect } from "~/features/admissions/intake-fields";
import motion from "~/features/shared/form-motion.module.css";
import { formatMessage } from "../../../../i18n/format-message";
import copyPt from "../../../../i18n/pt";
import type { EnrollmentModel } from "../new-student-dialog";
import { classNameIn, enrolledText, type ClassChoice } from "./class-labels";
import styles from "./class-section.module.css";
import { ChoiceField } from "./fields";
import form from "./form.module.css";
import scale from "./scale.module.css";

const ENTRIES = [
  { id: "CURRENT", label: copyPt.thisSemester },
  { id: "NEXT", label: copyPt.nextSemester },
] as const;
const SCHEDULES = [
  { id: "REGULAR", label: copyPt.regular },
  { id: "VIP", label: "VIP" },
  { id: "PERSONALIZED", label: "PPT" },
] as const;
const FORMATS = [
  { id: "IN_PERSON", label: copyPt.inPerson },
  { id: "ONLINE", label: copyPt.online },
] as const;
const ANY_TEACHER = "all";
const SKELETON_ROWS = ["first", "second", "third", "fourth"];

type ModelProps = { model: EnrollmentModel };
type Filters = Pick<EnrollmentModel, "stageId" | "format" | "scheduleType" | "entryPeriod">;

/** Another filter, another list: the teacher and the class chosen before no longer apply. */
function applyFilters(model: EnrollmentModel, patch: Partial<Filters>): void {
  model.setDirty(true);
  model.setTeacherSelection(null);
  model.setSelectedId("");
  if (patch.stageId !== undefined) model.setStageId(patch.stageId);
  if (patch.format) model.setFormat(patch.format);
  if (patch.scheduleType) model.setScheduleType(patch.scheduleType);
  if (patch.entryPeriod) model.setEntryPeriod(patch.entryPeriod);
}

const canCaptureLead = (model: EnrollmentModel): boolean =>
  !model.candidateId && !model.existingStudentId;

function TeacherFilter({ model }: ModelProps): ReactElement {
  const choices = model.options.data?.classes ?? [];
  const teachers = [
    ...new Map(
      choices.flatMap((choice) =>
        choice.teacherId ? [[choice.teacherId, choice.teacherName] as const] : [],
      ),
    ),
  ].toSorted(([, left], [, right]) => left.localeCompare(right, "pt-BR"));
  const options = [
    { value: ANY_TEACHER, label: copyPt.allTeachers },
    ...teachers.map(([value, label]) => ({ value, label })),
  ];
  return (
    <div className={`${form.labelled} ${form.grow}`}>
      <span aria-hidden="true" className={scale.label}>
        {copyPt.teacher}
      </span>
      <Select
        items={options}
        onValueChange={(next) => {
          const teacher = options.find((option) => option.value === next);
          model.setDirty(true);
          model.setSelectedId("");
          model.setTeacherSelection(
            !teacher || teacher.value === ANY_TEACHER
              ? null
              : { id: teacher.value, label: teacher.label },
          );
        }}
        value={model.teacherSelection?.id ?? ANY_TEACHER}
      >
        <SelectTrigger aria-label={copyPt.teacher}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

function ClassFilters({ model }: ModelProps): ReactElement {
  const { lead, stageId, entryPeriod } = model;
  return (
    <div className={form.filters}>
      <div className={form.stage}>
        <IntakeStageSelect
          disabled={lead?.englishExperience === "SOME"}
          initialOnly={!lead || lead.englishExperience === "NONE"}
          onChange={(next) => applyFilters(model, { stageId: next })}
          openOnFocus={false}
          shortValue
          value={stageId}
        />
      </div>
      <ChoiceField
        label={copyPt.entry}
        onChange={(next) => applyFilters(model, { entryPeriod: next })}
        options={ENTRIES}
        value={entryPeriod}
      />
      <ChoiceField
        label={copyPt.format2}
        onChange={(next) => applyFilters(model, { scheduleType: next })}
        options={SCHEDULES}
        value={model.scheduleType}
      />
      <ChoiceField
        label={copyPt.format}
        onChange={(next) => applyFilters(model, { format: next })}
        options={FORMATS}
        value={model.format}
      />
      <TeacherFilter model={model} />
    </div>
  );
}

/** Still at hand with a stage chosen: the test may be what decides the stage. */
function PlacementButton({ model }: ModelProps): ReactElement | null {
  if (!canCaptureLead(model) || (!model.stageId && model.entryPeriod !== "NEXT")) return null;
  return (
    <div className={`${form.flushStart} ${motion.enter}`}>
      <Button onClick={() => model.setCapturingLead(true)} size="sm" type="button" variant="ghost">
        <ClipboardCheck aria-hidden="true" />
        {model.draftLead ? copyPt.reviewPlacementTest : copyPt.placementTest}
      </Button>
    </div>
  );
}

/** The class waits for the placement test: the test is the only thing to do here. */
function PlacementNotice({ model }: ModelProps): ReactElement {
  const { lead, draftLead } = model;
  const placement = draftLead?.placement;
  return (
    <div className={`${form.notice} ${motion.enter}`}>
      <CalendarClock aria-hidden="true" className="size-5" />
      <div>
        <strong>
          {placement
            ? formatMessage(
                copyPt.formatPlacementTestSetForAt,
                placement.date.split("-").toReversed().join("/"),
                placement.startTime,
              )
            : copyPt.studentStageMissing}
        </strong>
        <p>{copyPt.theStageAndTheClassDependOnTheResult}</p>
      </div>
      {lead ? (
        <Button
          nativeButton={false}
          render={<Link href={`/interessados/${lead.id}`} rel="noreferrer" target="_blank" />}
          size="sm"
          variant="secondary"
        >
          {copyPt.goToPlacementTest}
          <ArrowUpRight aria-hidden="true" />
          <span className="sr-only"> {copyPt.parentheticalOpensInAnotherTab}</span>
        </Button>
      ) : null}
      {!lead && canCaptureLead(model) ? (
        <Button
          onClick={() => model.setCapturingLead(true)}
          size="sm"
          type="button"
          variant="secondary"
        >
          {copyPt.reviewPlacementTest}
        </Button>
      ) : null}
    </div>
  );
}

function emptyText(model: EnrollmentModel): { title: string; detail: string } {
  const next = model.entryPeriod === "NEXT";
  if (!next && !model.stageId)
    return {
      title: copyPt.chooseTheStageToSeeTheClasses,
      detail: copyPt.anyoneWhoHasAlreadyStudiedEnglishTakesThePlacement,
    };
  if (!model.options.data?.semester)
    return {
      title: next
        ? copyPt.theresNoNextSemesterRegistered
        : copyPt.thereIsNoCurrentSemesterRegistered,
      detail: copyPt.theClassCanBeSetLaterOnTheStudent,
    };
  return {
    title: copyPt.noClassWithTheseFilters,
    detail: copyPt.changeTheTypeTheFormatOrTheTeacherThe,
  };
}

function EmptyClasses({ model }: ModelProps): ReactElement {
  const { title, detail } = emptyText(model);
  const missingStage = !model.stageId && model.entryPeriod === "CURRENT";
  return (
    <div className={`${form.notice} ${motion.enter}`} key={title}>
      <CalendarSearch aria-hidden="true" className="size-5" />
      <div>
        <strong>{title}</strong>
        <p>{detail}</p>
      </div>
      {missingStage && canCaptureLead(model) ? (
        <Button
          onClick={() => model.setCapturingLead(true)}
          size="sm"
          type="button"
          variant="secondary"
        >
          {copyPt.scheduleAPlacementTest}
        </Button>
      ) : null}
    </div>
  );
}

/** Five bars on the columns of a loaded line, so the classes land where they were promised. */
function LoadingClasses(): ReactElement {
  return (
    <div aria-busy="true" className={styles.list}>
      <p className="sr-only" role="status">
        {copyPt.loadingClasses}
      </p>
      {SKELETON_ROWS.map((row) => (
        <div aria-hidden="true" className={styles.item} data-loading key={row}>
          <InlineSkeleton className="size-5 rounded-full" shape="block" />
          <InlineSkeleton className="h-4 w-40" />
          <InlineSkeleton className="h-4 w-32" />
          <span />
          <InlineSkeleton className="h-4 w-14" />
        </div>
      ))}
    </div>
  );
}

function ClassList({
  choices,
  all,
  model,
}: ModelProps & { choices: readonly ClassChoice[]; all: readonly ClassChoice[] }): ReactElement {
  return (
    <div aria-label={copyPt.classChoice} className={`${styles.list} ${motion.enter}`} role="group">
      {choices.map((choice) => {
        const selected = choice.id === model.selectedId;
        const { title, mark } = classNameIn(choice, all);
        return (
          <button
            aria-pressed={selected}
            className={styles.item}
            key={choice.id}
            onClick={() => {
              model.setDirty(true);
              model.setSelectedId(selected ? "" : choice.id);
            }}
            type="button"
          >
            <span className={styles.mark}>
              {selected ? <Check aria-hidden="true" className={`size-3.5 ${motion.pop}`} /> : null}
            </span>
            <strong>{title}</strong>
            <span>{choice.teacherName}</span>
            <span>{mark}</span>
            <span>{enrolledText(choice)}</span>
          </button>
        );
      })}
    </div>
  );
}

function Classes({ model }: ModelProps): ReactElement {
  const { options, teacherSelection, stageId, entryPeriod } = model;
  const all = options.data?.classes ?? [];
  const choices = all.filter(
    (choice) => !teacherSelection || choice.teacherId === teacherSelection.id,
  );
  if (!stageId && entryPeriod === "CURRENT") return <EmptyClasses model={model} />;
  if (options.isFetching && !options.data) return <LoadingClasses />;
  if (options.error)
    return (
      <ToastAlert variant="destructive">
        {options.error.message}
        <Button onClick={() => void options.refetch()} size="sm" variant="secondary">
          {copyPt.tryAgain2}
        </Button>
      </ToastAlert>
    );
  return choices.length > 0 ? (
    <ClassList all={all} choices={choices} model={model} />
  ) : (
    <EmptyClasses model={model} />
  );
}

/** Stage, filters and the classes as lines: schedule first, which is what the family asks about. */
export function ClassSection({ model }: ModelProps): ReactElement {
  const { existingEnrollment } = model;
  if (existingEnrollment)
    return (
      <div className={`${form.notice} ${motion.enter}`}>
        <Users aria-hidden="true" className="size-5" />
        <div>
          <strong>{existingEnrollment.class.portalClassName}</strong>
          <p>{copyPt.thisStudentsClassIsAlreadyDefined}</p>
        </div>
      </div>
    );
  if (model.waitingPlacement) return <PlacementNotice model={model} />;
  return (
    <div className="grid gap-4">
      <ClassFilters model={model} />
      <Classes model={model} />
      <PlacementButton model={model} />
    </div>
  );
}
