"use client";
import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import { useState, type JSX as ReactJSX } from "react";
import { TaskDialog, NarrativeField } from "~/features/shared/task-form";
import { TextControl, SelectControl } from "~/features/classes/form-controls";
import { dateOnly } from "./shared";
import { toDateOnlySaoPaulo } from "~/lib/format";
import { useMovementModel, type MovementModel, type MovementProps } from "./movement-model";
import { Button } from "@lazuli/ui";
import { ClassPlanForm } from "./plan-form";
import { compatible } from "./model";
import styles from "./forms.module.css";

export function MovementForm(props: MovementProps): ReactJSX.Element {
  const model = useMovementModel(props);
  const { rows, decline, board, onClose } = props;
  const [creating, setCreating] = useState(false);
  if (creating)
    return (
      <ClassPlanForm
        semesterId={model.targetSemesterId}
        initialStageId={rows.length === 1 ? (rows[0]?.stageId ?? undefined) : undefined}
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
      actionSize="sm"
      title={decline ? copyPt.registerNonContinuity : copyPt.transferStudents}
      description={`${rows.length} ${rows.length === 1 ? "aluno" : "alunos"} · ${board.semester.name}`}
      formId="organization-movement"
      firstField={decline ? "movement-reason" : "movement-plan"}
      submitLabel={decline ? copyPt.registerNonContinuity : copyPt.saveTransferToReview}
      pending={model.pending}
      error={model.error}
      onClose={onClose}
      bodyRef={model.body}
    >
      <MovementFields onCreate={() => setCreating(true)} props={props} model={model} />
    </TaskDialog>
  );
}

function MovementFields({
  onCreate,
  props,
  model,
}: {
  onCreate: () => void;
  props: MovementProps;
  model: MovementModel;
}): ReactJSX.Element {
  return (
    <form className={styles.form} id="organization-movement" noValidate onSubmit={model.submit}>
      <MovementSummary {...props} />
      {props.decline ? (
        <p className={styles.small}>
          {formatMessage(copyPt.declineKeepsCurrent, props.board.semester.name)}
        </p>
      ) : (
        <>
          <MovementDestination model={model} rows={props.rows} />
          {props.rows.length === 1 && (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="w-fit"
              onClick={onCreate}
            >
              {copyPt.createEmptyClass}
            </Button>
          )}
        </>
      )}
      {(props.decline || props.rows.length > 1) && (
        <NarrativeField
          name="movement-reason"
          label={props.decline ? copyPt.reason : copyPt.optionalReason}
          value={model.reason}
          onChange={model.changeReason}
          placeholder={copyPt.timetableAdaptationOrOtherCombined}
          rows={2}
          error={model.errors.reason}
        />
      )}
    </form>
  );
}

function MovementSummary({ rows, board }: MovementProps): ReactJSX.Element {
  return (
    <div className={styles.summary}>
      {rows.map((row) => (
        <div className={styles.row} key={row.id}>
          <strong>{row.studentName}</strong>
          <span className={styles.small}>
            {row.stageCode} ·{" "}
            {board.plans.find((plan) => plan.id === row.planId)?.name ?? copyPt.noClass}
          </span>
        </div>
      ))}
    </div>
  );
}

function MovementDestination({
  model,
  rows,
}: {
  model: MovementModel;
  rows: MovementProps["rows"];
}): ReactJSX.Element {
  return (
    <>
      <SelectControl
        name="movement-semester"
        label={copyPt.periodOfDestination}
        value={model.targetSemesterId}
        onChange={model.changeSemester}
        choices={(model.periods.data ?? [])
          .filter((period) => dateOnly(period.endDate) >= toDateOnlySaoPaulo(new Date()))
          .map((period) => ({ value: period.id, label: period.name }))}
      />
      {model.targetError && (
        <p role="alert" className={styles.attention}>
          {model.targetError}
        </p>
      )}
      <SelectControl
        name="movement-plan"
        label={copyPt.destinationClass}
        value={model.planId}
        onChange={model.changePlan}
        choices={(model.targetBoard?.plans ?? [])
          .filter(
            (plan) =>
              plan.active &&
              rows.every((row) => row.continuity !== "CHANGE" || compatible(row, plan)),
          )
          .map((plan) => ({
            value: plan.id,
            label: plan.name,
          }))}
        error={model.errors.planId}
      />
      <div className="w-40">
        <TextControl
          name="movement-date"
          label={copyPt.validFrom}
          value={model.date}
          onChange={model.changeDate}
          inputMode="numeric"
          placeholder={copyPt.ddMmYyyyLabel}
          error={model.errors.effectiveDate}
        />
      </div>
      <p className={styles.small}>
        {copyPt.theStudentRemainsCurrentClassUntilIncompatibilitiesBeforeConfirmation}
      </p>
    </>
  );
}
