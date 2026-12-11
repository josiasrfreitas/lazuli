"use client";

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
  { state: "normal", label: "Normal", stateName: "normal" },
  { state: "foco", label: "Foco", stateName: "com foco" },
  { state: "invalido", label: "Inválido", stateName: "inválido" },
  { state: "desabilitado", label: "Desabilitado", stateName: "desabilitado" },
];

const SHIFTS = [
  { value: "manha", label: "Manhã" },
  { value: "tarde", label: "Tarde" },
  { value: "noite", label: "Noite" },
];

const PEOPLE: readonly SearchSelectOption[] = [
  { id: "ds-ana", label: "Ana Martins", description: "Responsável financeira" },
  { id: "ds-bruno", label: "Bruno Costa" },
  { id: "ds-carla", label: "Carla Menezes" },
];

type ControlInput = { state: FieldState; name: string; stateName: string };

function InputControl({ state, name, stateName }: ControlInput): ReactElement {
  return (
    <Field disabled={state === "desabilitado"} name={name}>
      <Label className="sr-only">Nome do aluno {stateName}</Label>
      <Input defaultValue="Ana Beatriz" invalid={state === "invalido"} size="sm" />
    </Field>
  );
}

function TextareaControl({ state, name, stateName }: ControlInput): ReactElement {
  return (
    <Field disabled={state === "desabilitado"} name={name}>
      <Label className="sr-only">Observação {stateName}</Label>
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
      <SelectTrigger aria-label={`Turno ${stateName}`} invalid={state === "invalido"} size="sm">
        <SelectValue placeholder="Selecione o turno" />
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
        Aceita avisos <span className="sr-only">({stateName})</span>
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
      Ativo <span className="sr-only">({stateName})</span>
    </label>
  );
}

function SegmentedControlSample({ state, stateName }: ControlInput): ReactElement {
  const [value, setValue] = useState<string | null>("presencial");
  return (
    <SegmentedControl
      aria-label={`Modalidade ${stateName}`}
      disabled={state === "desabilitado"}
      invalid={state === "invalido"}
      onValueChange={setValue}
      size="sm"
      value={value}
    >
      <SegmentedControlItem value="presencial">Presencial</SegmentedControlItem>
      <SegmentedControlItem value="online">Online</SegmentedControlItem>
    </SegmentedControl>
  );
}

function SearchSelectSample({ state, name, stateName }: ControlInput): ReactElement {
  const [query, setQuery] = useState("");
  const [value, setValue] = useState<SearchSelectOption | null>(null);
  const search = query.trim().toLocaleLowerCase("pt-BR");
  return (
    <Field name={name}>
      <Label className="sr-only">Responsável {stateName}</Label>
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
        placeholder="Buscar pessoa"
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
    label: "Segmentado",
    render: (input) => <SegmentedControlSample {...input} />,
  },
  {
    id: "search-select",
    label: "Busca com seleção",
    render: (input) => <SearchSelectSample {...input} />,
  },
];

export function FieldsSection(): ReactElement {
  return (
    <DesignSection
      id="campos"
      title="Campos"
      description="Cada controle normal, com foco, inválido e desabilitado. A coluna de foco aplica o anel pela página para comparar; Tab mostra o foco real em qualquer amostra."
    >
      <DesignGroup
        title="Estados dos controles"
        note="O Switch não tem estado inválido próprio: aria-invalid não muda o desenho."
      >
        <div className="overflow-x-auto">
          <table className="w-full min-w-224 table-fixed text-left text-caption">
            <thead>
              <tr className="border-b border-border text-micro text-muted-foreground">
                <th className="w-36 py-1.5 pr-4 font-semibold" scope="col">
                  Controle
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
