import copyPt from "../../i18n/pt";
import type { JSX as ReactJSX } from "react";
import type { RouterOutputs } from "@lazuli/api";
import { Badge, Checkbox } from "@lazuli/ui";
import { SelectControl } from "~/features/classes/form-controls";
import type { PendingGroup } from "~/features/class-organization/model";
import { Choices } from "./shared";
import { SlotFields } from "./slot-fields";
import type { ClassPlanModel } from "./class-plan-model";

type Options = RouterOutputs["classes"]["formOptions"] | undefined;
type Person = { id: string; name: string; label: string; lead: boolean };

export function ClassPlanFields({
  group,
  model,
  options,
}: {
  group: PendingGroup | undefined;
  model: ClassPlanModel;
  options: Options;
}): ReactJSX.Element {
  return (
    <form id="semester-plan" noValidate className="grid gap-4 pt-4" onSubmit={model.submit}>
      <PlanKindFormat model={model} />
      <PlanTeacherStage model={model} options={options} />
      <SlotFields
        slots={model.slots}
        onChange={model.changeSlots}
        error={model.validation.errors.slots}
      />
      {group && <GroupPeople group={group} model={model} />}
      <p className="text-caption text-muted-foreground">
        {copyPt.newSchedulesUp2HoursWeekSetBeforeConfirmation}
      </p>
    </form>
  );
}

function PlanKindFormat({ model }: { model: ClassPlanModel }): ReactJSX.Element {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Choices
        name="plan-kind"
        label={copyPt.format2}
        value={model.kind}
        options={{ REGULAR: "Regular", PERSONALIZED: "PPT", VIP: "VIP" }}
        onChange={model.changeKind}
      />
      <Choices
        name="plan-format"
        label={copyPt.format}
        value={model.format}
        options={{ IN_PERSON: copyPt.inPerson, ONLINE: "Online" }}
        onChange={model.changeFormat}
      />
    </div>
  );
}

function PlanTeacherStage({
  model,
  options,
}: {
  model: ClassPlanModel;
  options: Options;
}): ReactJSX.Element {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <SelectControl
        name="plan-teacher"
        label={copyPt.teacher}
        value={model.teacher}
        onChange={model.changeTeacher}
        choices={[
          { value: "pending", label: copyPt.setLater },
          ...(options?.teachers ?? []).map((row) => ({ value: row.id, label: row.name })),
        ]}
        error={model.validation.errors.teacherId}
      />
      {model.kind !== "PERSONALIZED" && (
        <SelectControl
          name="plan-stage"
          label={copyPt.sharedStage}
          value={model.stage}
          onChange={model.changeStage}
          choices={(options?.stages ?? []).map((row) => ({
            value: row.id,
            label: `${row.internalCode} · ${row.name}`,
          }))}
          error={model.validation.errors.sharedStageId}
        />
      )}
    </div>
  );
}

function GroupPeople({
  group,
  model,
}: {
  group: PendingGroup;
  model: ClassPlanModel;
}): ReactJSX.Element {
  return (
    <fieldset className="grid gap-2">
      <legend className="text-caption font-medium mb-2">{copyPt.peopleForThisClass}</legend>
      {groupPeople(group).map((person) => (
        <GroupPerson
          key={person.id}
          person={person}
          checked={model.selected.includes(person.id)}
          onChange={(checked) => model.togglePerson(person.id, checked)}
        />
      ))}
      <p className="text-caption text-muted-foreground">
        {copyPt.classProposalsSavedTogetherConfirmAllocationsCompleteEnrollmentEnrollment}
      </p>
    </fieldset>
  );
}

function groupPeople(group: PendingGroup): Person[] {
  return [
    ...group.rows.map((row) => ({
      id: row.id,
      name: row.studentName,
      label: row.sourceClassId ? copyPt.classSwapping : copyPt.waitingClass,
      lead: false,
    })),
    ...group.leads.map((lead) => ({
      id: lead.id,
      name: lead.fullName,
      label: copyPt.enrollmentToComplete,
      lead: true,
    })),
  ];
}

function GroupPerson({
  person,
  checked,
  onChange,
}: {
  person: Person;
  checked: boolean;
  onChange: (checked: boolean) => void;
}): ReactJSX.Element {
  return (
    <label className="flex items-center gap-2 text-caption">
      <Checkbox size="sm" checked={checked} onCheckedChange={onChange} />
      <span className="grid gap-1">
        <span>{person.name}</span>
        <span className="flex items-center gap-2">
          <Badge variant={person.lead ? "info" : "neutral"}>
            {person.lead ? "Lead" : copyPt.schoolStudent}
          </Badge>
          <span className="text-muted-foreground">{person.label}</span>
        </span>
      </span>
    </label>
  );
}
