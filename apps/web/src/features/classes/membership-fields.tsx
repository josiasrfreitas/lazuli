"use client";
import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import type { ReactElement } from "react";
import { CalendarDays, Search } from "lucide-react";
import { Alert, Field, FormRow, Input, Label, SearchSelect } from "@lazuli/ui";
import { STUDENT_STATUS_LABELS, studentStatusSchema } from "@lazuli/validators";
import type { RouterOutputs } from "@lazuli/api";
import { SelectControl } from "./form-controls";
import type { MembershipMode, useMembershipState } from "./membership-state";

type State = ReturnType<typeof useMembershipState>;
type Options = RouterOutputs["classes"]["formOptions"];
type Props = {
  mode: MembershipMode;
  sourceName?: string | undefined;
  state: State;
  options: Options;
  scheduleType: "REGULAR" | "PERSONALIZED" | "VIP";
};
type Candidate = State["students"][number];

/** The status that this entry will change to active; nothing for who already is or is arriving. */
function returningStatus({ status }: Candidate): string | null {
  const known = studentStatusSchema.parse(status);
  return known === "ACTIVE" || known === "INTAKE" ? null : STUDENT_STATUS_LABELS[known];
}
export function candidateLabel(student: Candidate): string {
  const status = returningStatus(student);
  return status ? `${student.fullName} · ${status}` : student.fullName;
}
function ReturningNotice({ state }: { state: State }): ReactElement | null {
  const chosen = state.students.find((student) => student.id === state.selectedId);
  const status = chosen && returningStatus(chosen);
  return status ? (
    <Alert variant="info">{formatMessage(copyPt.studentReturnsToActive, status)}</Alert>
  ) : null;
}
function StudentChoice({ mode, state }: Pick<Props, "mode" | "state">): ReactElement {
  const choices =
    mode === "ENTRY"
      ? state.students.map((item) => ({ id: item.id, label: candidateLabel(item) }))
      : state.paused.map((item) => ({
          id: item.id,
          label: `${item.student.fullName} · ${item.class.portalClassName}`,
        }));
  return (
    <Field name="studentSearch">
      <Label className="flex items-center gap-1.5">
        <Search aria-hidden="true" className="size-3.5" />
        {copyPt.searchStudents}
      </Label>
      <SearchSelect
        name="studentSearch"
        placeholder={copyPt.nameDocumentOrTelephone}
        query={state.search}
        value={choices.find((choice) => choice.id === state.selectedId) ?? null}
        options={choices}
        onQueryChange={state.setSearch}
        onSelect={(choice) => state.setSelectedId(choice.id)}
        onClear={() => state.setSearch("")}
        loading={state.searching}
        failed={state.searchFailed}
        disabled={state.pending}
        openOnFocus
        emptyMessage={copyPt.noStudentFound2}
      />
    </Field>
  );
}
function PlacementFields({ mode, state, options, scheduleType }: Props): ReactElement {
  return (
    <div className="grid gap-3">
      <FormRow>
        <Field>
          <Label htmlFor="entryDate" className="flex items-center gap-1.5">
            <CalendarDays aria-hidden="true" className="size-3.5" />
            {mode === "RETURN" ? copyPt.dateOfReturn : copyPt.dateOfEntry}
          </Label>
          <Input
            id="entryDate"
            name="entryDate"
            autoComplete="off"
            placeholder={copyPt.ddMmYyyyLabel}
            size="sm"
            inputMode="numeric"
            value={state.date}
            disabled={state.pending}
            onChange={(event) => state.setDate(event.target.value)}
          />
        </Field>
        {scheduleType === "PERSONALIZED" && (
          <SelectControl
            name="stageId"
            label={copyPt.individualStep}
            value={state.stageId}
            onChange={state.setStageId}
            choices={options.stages.map((item) => ({
              value: item.id,
              label: `${item.internalCode} · ${item.name}`,
            }))}
          />
        )}
      </FormRow>
      {mode === "RETURN" && (
        <p className="text-caption text-muted-foreground">
          {copyPt.theReturnBeginsNewAcademicPlacementPreservesPreviousPath}
        </p>
      )}
    </div>
  );
}
export function MembershipFields(props: Props): ReactElement {
  return (
    <div className="space-y-4">
      {props.sourceName ? (
        <p className="text-body font-medium">{props.sourceName}</p>
      ) : (
        <StudentChoice mode={props.mode} state={props.state} />
      )}
      {props.mode === "ENTRY" && <ReturningNotice state={props.state} />}
      <PlacementFields {...props} />
    </div>
  );
}
