"use client";
import copyPt from "../../i18n/pt";
import type { ReactElement } from "react";
import { CalendarDays, Search } from "lucide-react";
import { Field, FormRow, Input, Label, SearchSelect } from "@lazuli/ui";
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
function StudentChoice({ mode, state }: Pick<Props, "mode" | "state">): ReactElement {
  const choices =
    mode === "ENTRY"
      ? state.students.map((item) => ({ id: item.id, label: item.fullName }))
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
      <PlacementFields {...props} />
    </div>
  );
}
