import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { useState, type JSX as ReactJSX } from "react";
import type { ComponentProps } from "react";
import Link from "next/link";
import { CalendarDays, ClipboardCheck, ArrowUpRight } from "lucide-react";
import { normalizeSearch } from "@lazuli/domain";
import type { RouterOutputs } from "@lazuli/api";
import {
  Button,
  EmptyState,
  Field,
  Label,
  SearchSelect,
  type SearchSelectOption,
} from "@lazuli/ui";
import { InterestChoice } from "~/features/admissions/candidate-fields";
import { IntakeStageSelect } from "~/features/admissions/intake-fields";
import { IntakeClasses } from "./intake-classes";
import type { LeadRegistration } from "~/features/admissions/lead-capture-dialog";

export type IntakeFilters = {
  stageId: string | null;
  format: "IN_PERSON" | "ONLINE";
  scheduleType: "REGULAR" | "PERSONALIZED" | "VIP";
  entryPeriod: "CURRENT" | "NEXT";
};

type Props = {
  draftRegistration?: LeadRegistration | null | undefined;
  filters: IntakeFilters;
  lead:
    | Pick<RouterOutputs["admissions"]["byId"], "id" | "englishExperience" | "stageId">
    | undefined;
  enrollment: RouterOutputs["students"]["pendingActions"]["enrollment"] | undefined;
  classes: ComponentProps<typeof IntakeClasses>;
  onCaptureLead: (() => void) | undefined;
};

export function IntakePedagogy({
  filters,
  lead,
  enrollment,
  classes,
  onCaptureLead,
  draftRegistration,
}: Props): ReactJSX.Element {
  const waitingPlacement =
    draftRegistration?.lead.englishExperience === "SOME" ||
    (lead?.englishExperience === "SOME" && !lead.stageId);
  if (enrollment) return <ExistingEnrollmentSummary enrollment={enrollment} />;
  return (
    <IntakeClassChoices
      filters={filters}
      classes={classes}
      waitingPlacement={waitingPlacement}
      lead={lead}
      draftRegistration={draftRegistration}
      onCaptureLead={onCaptureLead}
    />
  );
}

function ExistingEnrollmentSummary({
  enrollment,
}: {
  enrollment: NonNullable<Props["enrollment"]>;
}): ReactJSX.Element {
  return (
    <section className="grid gap-2 rounded-lg border border-border p-5">
      <h2 className="font-body text-(length:--lz-text-h3) leading-(--lz-leading-h3) font-semibold">
        {enrollment.class.portalClassName}
      </h2>
      <p className="text-sm">
        {enrollment.class.format === "ONLINE" ? copyPt.online : copyPt.inPerson} ·{" "}
        {enrollment.class.sharedStage?.name ?? "PPT"}
      </p>
      <p className="text-caption text-muted-foreground">
        {copyPt.thisStudentsClassIsAlreadyDefined}
      </p>
    </section>
  );
}

type ControlsProps = Pick<Props, "filters" | "lead" | "draftRegistration" | "onCaptureLead"> & {
  onFiltersChange: (filters: IntakeFilters) => void;
  teacherSelection: SearchSelectOption | null;
  teacherChoices: RouterOutputs["students"]["intakeOptions"]["classes"];
  onTeacherChange: (teacher: SearchSelectOption | null) => void;
};

export function IntakePedagogyControls({
  filters,
  onFiltersChange,
  lead,
  draftRegistration,
  onCaptureLead,
  teacherSelection,
  teacherChoices,
  onTeacherChange,
}: ControlsProps): ReactJSX.Element {
  const waitingPlacement =
    draftRegistration?.lead.englishExperience === "SOME" ||
    (lead?.englishExperience === "SOME" && !lead.stageId);
  return (
    <div className="flex min-w-0 flex-wrap items-stretch gap-x-5 gap-y-3">
      <fieldset className="min-w-0">
        <legend className="text-caption text-muted-foreground">{copyPt.studentEntry}</legend>
        <div className="mt-1 flex flex-wrap items-end gap-2">
          <div className="w-44 min-w-0 shrink-0">
            <IntakeStageSelect
              value={filters.stageId}
              onChange={(stageId) => onFiltersChange({ ...filters, stageId })}
              initialOnly={!lead || lead.englishExperience === "NONE"}
              disabled={waitingPlacement || lead?.englishExperience === "SOME"}
            />
          </div>
          <div className="w-fit shrink-0">
            <InterestChoice
              label={copyPt.entry}
              value={filters.entryPeriod}
              options={{ CURRENT: copyPt.thisSemester, NEXT: copyPt.nextSemester }}
              onChange={(value) =>
                onFiltersChange({ ...filters, entryPeriod: value as IntakeFilters["entryPeriod"] })
              }
            />
          </div>
          <LevelingButton draftRegistration={draftRegistration} onCaptureLead={onCaptureLead} />
        </div>
      </fieldset>
      <div className="min-w-0 border-s border-border ps-4">
        <fieldset className="min-w-0">
          <legend className="text-caption text-muted-foreground">{copyPt.classFilters}</legend>
          <div className="mt-1 flex flex-wrap items-end gap-2">
            <IntakeFilterFields filters={filters} onFiltersChange={onFiltersChange} />
            <TeacherSearch
              value={teacherSelection}
              choices={teacherChoices}
              onChange={onTeacherChange}
            />
          </div>
        </fieldset>
      </div>
    </div>
  );
}

function LevelingButton({
  draftRegistration,
  onCaptureLead,
}: Pick<ControlsProps, "draftRegistration" | "onCaptureLead">): ReactJSX.Element | null {
  if (!onCaptureLead) return null;
  const label = draftRegistration ? copyPt.reviewPlacementTest : copyPt.placementTest;
  return (
    <Button
      variant="ghost"
      size="sm"
      onClick={onCaptureLead}
      aria-label={
        draftRegistration ? copyPt.reviewLeadAndPlacementTest : copyPt.registerLeadForPlacementTest
      }
      title={draftRegistration ? copyPt.reviewPlacementTest : copyPt.registerLeadForPlacementTest}
    >
      <ClipboardCheck aria-hidden="true" />
      <span className="hidden min-[75rem]:inline">{label}</span>
    </Button>
  );
}

function IntakeFilterFields({
  filters,
  onFiltersChange,
}: Pick<ControlsProps, "filters" | "onFiltersChange">): ReactJSX.Element {
  const change = (patch: Partial<IntakeFilters>): void => onFiltersChange({ ...filters, ...patch });
  return (
    <div className="flex min-w-0 flex-wrap items-end gap-2">
      <div className="w-fit shrink-0">
        <InterestChoice
          label={copyPt.format2}
          value={filters.scheduleType}
          options={{ PERSONALIZED: "PPT", VIP: "VIP", REGULAR: "Regular" }}
          onChange={(value) => change({ scheduleType: value as IntakeFilters["scheduleType"] })}
        />
      </div>
      <div className="w-fit shrink-0">
        <InterestChoice
          label={copyPt.format}
          value={filters.format}
          options={{ IN_PERSON: copyPt.inPerson, ONLINE: "Online" }}
          onChange={(value) => change({ format: value as IntakeFilters["format"] })}
        />
      </div>
    </div>
  );
}

function TeacherSearch({
  value,
  choices,
  onChange,
}: {
  value: SearchSelectOption | null;
  choices: ControlsProps["teacherChoices"];
  onChange: (teacher: SearchSelectOption | null) => void;
}): ReactJSX.Element {
  const [query, setQuery] = useState("");
  const teachers = [
    ...new Map(
      choices
        .filter((choice) => choice.teacherId)
        .map((choice) => [choice.teacherId!, { id: choice.teacherId!, label: choice.teacherName }]),
    ).values(),
  ].toSorted((left, right) => left.label.localeCompare(right.label, "pt-BR"));
  const needle = normalizeSearch(query);
  return (
    <div className="w-48 min-w-0 shrink-0">
      <Field>
        <Label>{copyPt.teacher}</Label>
        <SearchSelect
          name="teacherId"
          placeholder={copyPt.searchTeachers}
          showSearchIcon
          value={value}
          query={query}
          options={teachers.filter((teacher) => normalizeSearch(teacher.label).includes(needle))}
          onQueryChange={setQuery}
          onSelect={(teacher) => {
            onChange(teacher);
            setQuery("");
          }}
          onClear={() => onChange(null)}
          emptyMessage={copyPt.noTeacherInTheAvailableClasses}
        />
      </Field>
    </div>
  );
}

function PlacementPending({
  lead,
  draftRegistration,
  onCaptureLead,
}: Pick<Props, "lead" | "draftRegistration" | "onCaptureLead">): ReactJSX.Element {
  return (
    <EmptyState
      icon={<ClipboardCheck />}
      title={copyPt.letsFinishThePlacementTest}
      description={copyPt.studentAlreadyRegisteredSomeExperienceEnglishFollowAcademicRegistration}
      action={
        lead ? (
          <Button
            variant="secondary"
            size="sm"
            nativeButton={false}
            render={<Link href={`/interessados/${lead.id}`} target="_blank" rel="noreferrer" />}
          >
            {copyPt.goToPlacementTest} <ArrowUpRight aria-hidden="true" />
            <span className="sr-only"> {copyPt.parentheticalOpensInAnotherTab}</span>
          </Button>
        ) : (
          <div className="grid justify-items-center gap-3">
            <p className="max-w-sm text-caption text-muted-foreground">
              {draftRegistration?.placement
                ? formatMessage(
                    copyPt.formatTheTestWillBeScheduledForAtWhenYou,
                    draftRegistration.placement.date.split("-").toReversed().join("/"),
                    draftRegistration.placement.startTime,
                  )
                : copyPt.saveTheRegistrationToCompleteThePlacementTest}
            </p>
            {onCaptureLead && (
              <Button variant="secondary" size="sm" onClick={onCaptureLead}>
                {copyPt.reviewPlacementTest}
              </Button>
            )}
          </div>
        )
      }
    />
  );
}

function IntakeClassChoices({
  filters,
  classes,
  waitingPlacement,
  lead,
  draftRegistration,
  onCaptureLead,
}: Pick<Props, "filters" | "classes" | "lead" | "draftRegistration" | "onCaptureLead"> & {
  waitingPlacement: boolean;
}): ReactJSX.Element {
  if (filters.entryPeriod === "NEXT" || (!waitingPlacement && filters.stageId))
    return (
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <IntakeClasses {...classes} />
      </div>
    );
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex flex-1 items-center justify-center rounded-lg border border-dashed border-border bg-muted/30">
        {waitingPlacement ? (
          <PlacementPending
            lead={lead}
            draftRegistration={draftRegistration}
            onCaptureLead={onCaptureLead}
          />
        ) : (
          <EmptyState
            icon={<CalendarDays />}
            title={copyPt.letsFindTheGang}
            description={copyPt.chooseAboveStageExploreClassesSchedulesAvailable}
          />
        )}
      </div>
    </div>
  );
}
