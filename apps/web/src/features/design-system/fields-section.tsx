"use client";
import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import { useState, type ReactElement, type ReactNode } from "react";

import {
  Checkbox,
  Field,
  Input,
  Label,
  SearchSelect,
  SegmentedControl,
  SegmentedControlItem,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Switch,
  Textarea,
  type SearchSelectOption,
} from "@lazuli/ui";

import { DesignGroup, DesignSection } from "./section";
import styles from "./design-system.module.css";

type FieldState = "normal" | "foco" | "invalido" | "desabilitado";

const STATES: ReadonlyArray<{ state: FieldState; label: string; stateName: string }> = [
  { state: "normal", label: copyPt.normal, stateName: "normal" },
  { state: "foco", label: copyPt.focus, stateName: copyPt.focus2 },
  { state: "invalido", label: copyPt.invalid, stateName: copyPt.invalid3 },
  { state: "desabilitado", label: copyPt.disabled, stateName: "desabilitado" },
];

const SHIFTS = [
  { value: "manha", label: copyPt.morning },
  { value: "tarde", label: copyPt.afternoon },
  { value: "noite", label: copyPt.evening },
];

const PEOPLE: readonly SearchSelectOption[] = [
  { id: "ds-ana", label: "Ana Martins", description: copyPt.financialController },
  { id: "ds-bruno", label: "Bruno Costa" },
  { id: "ds-carla", label: "Carla Menezes" },
];

type ControlInput = { state: FieldState; name: string; stateName: string };

function InputControl({ state, name, stateName }: ControlInput): ReactElement {
  return (
    <Field disabled={state === "desabilitado"} name={name}>
      <Label className="sr-only">
        {copyPt.studentName} {stateName}
      </Label>
      <Input defaultValue="Ana Beatriz" invalid={state === "invalido"} size="sm" />
    </Field>
  );
}

function TextareaControl({ state, name, stateName }: ControlInput): ReactElement {
  return (
    <Field disabled={state === "desabilitado"} name={name}>
      <Label className="sr-only">
        {copyPt.note} {stateName}
      </Label>
      <Textarea
        defaultValue="Prefere aulas no fim da tarde."
        invalid={state === "invalido"}
        rows={2}
      />
    </Field>
  );
}

function SelectControl({ state, name, stateName }: ControlInput): ReactElement {
  return (
    <Select defaultValue="tarde" disabled={state === "desabilitado"} items={SHIFTS} name={name}>
      <SelectTrigger
        aria-label={formatMessage(copyPt.formatShift, stateName)}
        invalid={state === "invalido"}
        size="sm"
      >
        <SelectValue placeholder={copyPt.selectTheTurn} />
      </SelectTrigger>
      <SelectContent>
        {SHIFTS.map((shift) => (
          <SelectItem key={shift.value} value={shift.value}>
            {shift.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function CheckboxControl({ state, name, stateName }: ControlInput): ReactElement {
  return (
    <Field disabled={state === "desabilitado"} name={name}>
      <label className="flex items-center gap-2 text-control">
        <Checkbox defaultChecked invalid={state === "invalido"} />
        {copyPt.acceptsWarnings} <span className="sr-only">({stateName})</span>
      </label>
    </Field>
  );
}

function SwitchControl({ state, name, stateName }: ControlInput): ReactElement {
  return (
    <label className="flex items-center gap-2 text-control">
      <Switch
        aria-invalid={state === "invalido" || undefined}
        defaultChecked
        disabled={state === "desabilitado"}
        name={name}
      />
      {copyPt.active} <span className="sr-only">({stateName})</span>
    </label>
  );
}

function SegmentedControlSample({ state, stateName }: ControlInput): ReactElement {
  const [value, setValue] = useState<string | null>("presencial");
  return (
    <SegmentedControl
      aria-label={formatMessage(copyPt.formatFormat, stateName)}
      disabled={state === "desabilitado"}
      invalid={state === "invalido"}
      onValueChange={setValue}
      size="sm"
      value={value}
    >
      <SegmentedControlItem value="presencial">{copyPt.inPerson}</SegmentedControlItem>
      <SegmentedControlItem value="online">{copyPt.online}</SegmentedControlItem>
    </SegmentedControl>
  );
}

function SearchSelectSample({ state, name, stateName }: ControlInput): ReactElement {
  const [query, setQuery] = useState("");
  const [value, setValue] = useState<SearchSelectOption | null>(null);
  const search = query.trim().toLocaleLowerCase("pt-BR");
  return (
    <Field name={name}>
      <Label className="sr-only">
        {copyPt.guardian} {stateName}
      </Label>
      <SearchSelect
        disabled={state === "desabilitado"}
        invalid={state === "invalido"}
        name={name}
        onClear={() => {
          setValue(null);
          setQuery("");
        }}
        onQueryChange={setQuery}
        onSelect={setValue}
        openOnFocus
        options={PEOPLE.filter((person) =>
          person.label.toLocaleLowerCase("pt-BR").includes(search),
        )}
        placeholder={copyPt.searchingForAPerson}
        query={query}
        showSearchIcon
        value={value}
      />
    </Field>
  );
}

const CONTROLS: ReadonlyArray<{
  id: string;
  label: string;
  render: (input: ControlInput) => ReactNode;
}> = [
  { id: "input", label: "Input", render: (input) => <InputControl {...input} /> },
  { id: "textarea", label: "Textarea", render: (input) => <TextareaControl {...input} /> },
  { id: "select", label: "Select", render: (input) => <SelectControl {...input} /> },
  { id: "checkbox", label: "Checkbox", render: (input) => <CheckboxControl {...input} /> },
  { id: "switch", label: "Switch", render: (input) => <SwitchControl {...input} /> },
  {
    id: "segmented",
    label: copyPt.segmented,
    render: (input) => <SegmentedControlSample {...input} />,
  },
  {
    id: "search-select",
    label: copyPt.searchWithSelection,
    render: (input) => <SearchSelectSample {...input} />,
  },
];

export function FieldsSection(): ReactElement {
  return (
    <DesignSection
      id="campos"
      title={copyPt.fields}
      description={copyPt.eachNormalFocusedInvalidDisabledControlFocusAnySample}
    >
      <DesignGroup
        title={copyPt.controlStates}
        note="O Switch não tem estado inválido próprio: aria-invalid não muda o desenho."
      >
        <div className="overflow-x-auto">
          <table className="w-full min-w-224 table-fixed text-left text-caption">
            <thead>
              <tr className="border-b border-border text-micro text-muted-foreground">
                <th className="w-36 py-1.5 pr-4 font-semibold" scope="col">
                  {copyPt.control}
                </th>
                {STATES.map((column) => (
                  <th className="py-1.5 pr-4 font-semibold" key={column.state} scope="col">
                    {column.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {CONTROLS.map((control) => (
                <tr
                  className="border-b border-border-subtle align-top last:border-b-0"
                  key={control.id}
                >
                  <th className="py-3 pr-4 text-control font-semibold" scope="row">
                    {control.label}
                  </th>
                  {STATES.map((column) => (
                    <td
                      className={
                        column.state === "foco" ? `${styles.forceFocus} py-3 pr-4` : "py-3 pr-4"
                      }
                      key={column.state}
                    >
                      {control.render({
                        state: column.state,
                        stateName: column.stateName,
                        name: `ds-${control.id}-${column.state}`,
                      })}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </DesignGroup>
    </DesignSection>
  );
}
