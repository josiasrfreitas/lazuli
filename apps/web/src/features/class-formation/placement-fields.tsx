"use client";
import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import { useState, type JSX as ReactJSX } from "react";
import type { RouterOutputs } from "@lazuli/api";
import { ToastAlert, Alert, Button } from "@lazuli/ui";
import { RecurringSchedule } from "~/features/students/new-student/intake-classes";
import { trpc } from "~/lib/trpc";
import { TextControl, SelectControl } from "~/features/classes/form-controls";
import { TaskDialog, NarrativeField } from "~/features/shared/task-form";
import { ClassPlanForm } from "~/features/class-formation/plan-form";
import { suggestedPlans } from "./model";
import {
  Choices,
  modes,
  type OrganizationBoard,
  type StudentContext,
} from "~/features/class-formation/shared";
import { usePlacementModel, type PlacementModel, type PlacementProps } from "./placement-model";

type Stages = RouterOutputs["classes"]["formOptions"]["stages"];

/** With nowhere to come from, or the same place kept, there is nothing to ask. */
const asksSource = ({ row, data }: Pick<PlacementProps, "row" | "data">): boolean =>
  row?.continuity !== "CHANGE" && data.progress.length > 0;

export function PlacementFields(props: PlacementProps): ReactJSX.Element {
  const { data, board, onClose } = props;
  const options = trpc.classes.formOptions.useQuery();
  const model = usePlacementModel(props);
  const [creating, setCreating] = useState(false);
  if (creating)
    return (
      <ClassPlanForm
        semesterId={board.semester.id}
        initialStageId={props.row?.stageId ?? undefined}
        onClose={() => setCreating(false)}
        onSaved={(id) => {
          model.changePlan(id);
          setCreating(false);
        }}
      />
    );
  return (
    <TaskDialog
      compactHeader
      size="extra-wide"
      actionSize="sm"
      title={copyPt.chooseDestinationClass}
      description={formatMessage(
        copyPt.formatSemester2,
        data.student.fullName,
        board.semester.name,
      )}
      formId="semester-placement"
      firstField={asksSource(props) ? "placement-source" : ""}
      submitLabel={model.planId === "pending" ? copyPt.keepInLine : copyPt.saveProposal}
      onClose={onClose}
      pending={model.pending}
      error={model.error ?? options.error?.message}
      bodyRef={model.validation.body}
    >
      <PlacementFormBody
        onCreate={() => setCreating(true)}
        row={props.row}
        data={data}
        board={board}
        model={model}
        stages={options.data?.stages}
      />
    </TaskDialog>
  );
}

function PlacementFormBody({
  onCreate,
  row,
  data,
  board,
  model,
  stages,
}: {
  onCreate: () => void;
  row: PlacementProps["row"];
  data: StudentContext;
  board: OrganizationBoard;
  model: PlacementModel;
  stages: Stages | undefined;
}): ReactJSX.Element {
  return (
    <form id="semester-placement" noValidate className="grid gap-4 pt-4" onSubmit={model.submit}>
      {asksSource({ row, data }) && <PlacementSourceControls data={data} model={model} />}
      <PlacementDestinationControls row={row} board={board} model={model} stages={stages} />
      <Button type="button" variant="secondary" size="sm" className="w-fit" onClick={onCreate}>
        {copyPt.createEmptyClass}
      </Button>
      <PlacementWarnings data={data} model={model} />
      {!row && (
        <NarrativeField
          name="placement-notes"
          label={copyPt.commentsOptional}
          placeholder={copyPt.desiredTimePreferenceOfModalityOrReasonForPending}
          value={model.notes}
          onChange={model.changeNotes}
          error={model.validation.errors.notes}
        />
      )}
    </form>
  );
}

function PlacementSourceControls({
  data,
  model,
}: {
  data: StudentContext;
  model: PlacementModel;
}): ReactJSX.Element {
  const options = {
    ...Object.fromEntries(
      data.progress.map((item) => [
        item.id,
        item.enrollment.class.scheduleType === "PERSONALIZED"
          ? `${item.enrollment.class.portalClassName} · ${item.stage.name}`
          : item.enrollment.class.portalClassName,
      ]),
    ),
    new: copyPt.newClass,
  };
  return (
    <div className="flex flex-wrap items-start gap-x-6 gap-y-4 [&>*]:min-w-0 [&>*]:max-w-full [&>*]:w-auto">
      <Choices
        name="placement-source"
        label={copyPt.whereDoesTheStudentComeFrom}
        value={model.sourceId}
        options={options}
        onChange={model.changeSource}
      />
      {model.sourceId !== "new" && (
        <Choices
          name="placement-mode"
          label={model.regularRollover ? copyPt.stageProgress : copyPt.stageForTheSemester}
          value={model.mode}
          options={
            model.regularRollover
              ? { ADVANCE: copyPt.stageForward, REPEAT: copyPt.repeatStage2 }
              : { CONTINUE: modes.CONTINUE, ADVANCE: modes.ADVANCE, REPEAT: modes.REPEAT }
          }
          onChange={(value) => model.changeMode(value as keyof typeof modes)}
        />
      )}
    </div>
  );
}

function PlacementDestinationControls({
  row,
  board,
  model,
  stages,
}: {
  board: OrganizationBoard;
  model: PlacementModel;
  stages: Stages | undefined;
  row: PlacementProps["row"];
}): ReactJSX.Element {
  const changing = row?.continuity === "CHANGE";
  const plans = changing ? suggestedPlans(row, board) : board.plans.filter((plan) => plan.active);
  return (
    <>
      <fieldset className="grid min-w-0 gap-2">
        <legend className="mb-2 text-sm font-medium">
          {copyPt.destinationClass}{" "}
          {changing
            ? "· " + (row.stageName ?? row.stageCode ?? copyPt.stageTbd)
            : "em " + board.semester.name}
        </legend>
        {plans.length > 0 ? (
          <div className="overflow-x-auto rounded-md border">
            <RecurringSchedule
              choices={plans.map((plan) => ({
                id: plan.id,
                name: plan.name,
                stageName: plan.stageName ?? plan.name,
                teacherName: plan.teacherName ?? copyPt.teacherTbd,
                scheduleType: plan.scheduleType,
                format: plan.format,
                slots: plan.slots,
              }))}
              selectedId={model.planId}
              onSelect={(id) => model.changePlan(id || "pending")}
            />
          </div>
        ) : (
          <p className="text-caption text-muted-foreground">
            {copyPt.noClassAvailableForThisDestination}
          </p>
        )}
        <Button
          type="button"
          variant="secondary"
          size="sm"
          className="w-fit"
          aria-pressed={model.planId === "pending"}
          onClick={() => model.changePlan("pending")}
        >
          {copyPt.stillNoClass}
        </Button>
        {model.validation.errors.planId && (
          <p role="alert" className="text-caption text-destructive">
            {model.validation.errors.planId}
          </p>
        )}
      </fieldset>
      {model.planId !== "pending" && (
        <p className="text-caption text-muted-foreground">
          {copyPt.proposalAvailableReviewLinksApplyAllocation}
        </p>
      )}
      <StageDateControls model={model} stages={stages} showStage={!changing} />
    </>
  );
}

function StageDateControls({
  model,
  stages,
  showStage,
}: {
  model: PlacementModel;
  stages: Stages | undefined;
  showStage: boolean;
}): ReactJSX.Element {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {showStage && model.individualStage && (
        <SelectControl
          name="placement-stage"
          label={copyPt.destinationStage}
          value={model.stageId}
          onChange={model.changeStage}
          choices={[
            { value: "pending", label: copyPt.tbd },
            ...(stages ?? []).map((item) => ({
              value: item.id,
              label: `${item.internalCode} · ${item.name}`,
            })),
          ]}
          error={model.validation.errors.stageId}
        />
      )}
      <TextControl
        name="placement-effective"
        label={copyPt.validFrom}
        placeholder={copyPt.ddMmYyyyLabel}
        inputMode="numeric"
        value={model.effectiveDate}
        onChange={model.changeDate}
        error={model.validation.errors.effectiveDate}
      />
    </div>
  );
}

function PlacementWarnings({
  data,
  model,
}: {
  data: StudentContext;
  model: PlacementModel;
}): ReactJSX.Element {
  return (
    <>
      {model.source && (
        <p className="text-caption text-muted-foreground">
          {copyPt.sourceLabel} {model.source.enrollment.class.portalClassName}
          {copyPt.resultLabel} {assessmentResult(model.source)}.
          {model.mode === "CONTINUE" ? " " + copyPt.theCurrentStageWillBeMaintained : ""}
        </p>
      )}
      {model.conflict && (
        <Alert className="grid gap-2" role="status" variant="warning">
          <p>
            {copyPt.renewalConflict}: {model.conflict.enrollment.class.portalClassName}{" "}
            {formatMessage(
              copyPt.formatRenewalConflict,
              model.conflict.enrollment.class.semester.name,
            )}
          </p>
          <Button
            className="w-fit"
            onClick={() => model.changeSource(model.conflict?.id ?? "new")}
            size="sm"
            type="button"
            variant="secondary"
          >
            {copyPt.renewalUseAsOrigin}
          </Button>
        </Alert>
      )}
      {data.student.status !== "ACTIVE" && data.student.status !== "INTAKE" && (
        <ToastAlert variant="warning">
          {copyPt.theRegistrationSuspendedOrInactiveProposalRequiresRegularizingStudent}
        </ToastAlert>
      )}
      {model.stageId === "pending" && model.mode === "ADVANCE" && (
        <Alert>{copyPt.thereNoNextStageIndicatedProposalPendingAcademicDecision}</Alert>
      )}
    </>
  );
}

function assessmentResult(source: StudentContext["progress"][number]): string {
  if (!source.assessment?.confirmedAt) return copyPt.confirmationPending;
  return source.assessment.decision === "APPROVED"
    ? copyPt.approvalConfirmed2
    : copyPt.repeatanceConfirmed;
}
