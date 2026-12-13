"use client";
import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import type { JSX as ReactJSX } from "react";
import { FormationProgress } from "./page-loading";
import { trpc } from "~/lib/trpc";
import { TaskDialog } from "~/features/shared/task-form";
import { stageLabel } from "~/features/class-organization/model";
import { useClassPlanModel, type ClassPlanProps } from "./class-plan-model";
import { ClassPlanFields } from "./class-plan-fields";

export function ClassPlanForm(props: ClassPlanProps): ReactJSX.Element {
  const options = trpc.classes.formOptions.useQuery();
  const model = useClassPlanModel(props);
  if (options.isPending) return <PlanLoading plan={props.plan} onClose={props.onClose} />;
  return (
    <TaskDialog
      key="ready-plan"
      compactHeader
      actionSize="sm"
      title={classPlanTitle(props)}
      description={
        props.initialStageId
          ? copyPt.classWillCreatedEmptyThenConfirmChoiceStudent
          : copyPt.timetablesTeachersAndCompositionsCanBeGraduallyPrepared
      }
      formId="semester-plan"
      firstField="plan-kind"
      submitLabel="Salvar turma"
      onClose={props.onClose}
      pending={model.pending}
      error={model.error ?? options.error?.message}
      bodyRef={model.validation.body}
    >
      <ClassPlanFields
        group={props.group}
        model={model}
        options={
          props.initialStageId && options.data
            ? {
                ...options.data,
                stages: options.data.stages.filter((stage) => stage.id === props.initialStageId),
              }
            : options.data
        }
      />
    </TaskDialog>
  );
}

function classPlanTitle({ plan, group }: ClassPlanProps): string {
  if (plan) return copyPt.editClass;
  if (group) return formatMessage(copyPt.formatCreateClass, stageLabel(group.stageCode));
  return copyPt.newClass;
}

function PlanLoading({
  plan,
  onClose,
}: Pick<ClassPlanProps, "plan" | "onClose">): ReactJSX.Element {
  return (
    <TaskDialog
      key="loading-plan"
      compactHeader
      actionSize="sm"
      title={plan ? copyPt.editClass : copyPt.newClass}
      description={copyPt.timeStageAndFaculty}
      formId="plan-loading"
      firstField=""
      submitLabel="Salvar turma"
      submitDisabled
      pending={false}
      onClose={onClose}
    >
      <FormationProgress label={copyPt.seekingTeachersAndStages} />
    </TaskDialog>
  );
}
