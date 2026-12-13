"use client";

import { Button } from "@lazuli/ui/components/button";
import { SegmentedControl, SegmentedControlItem } from "@lazuli/ui/components/segmented-control";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@lazuli/ui/components/select";
import { EyeOff, FlaskConical, RotateCcw } from "lucide-react";
import type { ReactElement } from "react";

import { refusalProfile } from "./fixtures/chat";
import {
  ALTERNATIVES,
  CHAT_SCENARIOS,
  PROFILES,
  SURFACES,
  VIEW_STATES,
  type ChatScenario,
  type Profile,
  type Surface,
  type ViewState,
  type WorkshopState,
} from "./model";
import styles from "./workshop.module.css";

/*
 * The Dev control bar of the workshop: alternative, profile, screen and scenario. It is a tool for
 * clicking through the prototype, styled apart from the product (dashed, sunken), and hideable.
 */

export const PROFILE_LABEL: Record<Profile, string> = {
  admin: "Administração",
  coordenacao: "Coordenação",
  secretaria: "Secretaria",
  dev: "Dev",
};

const SURFACE_LABEL: Record<Surface, string> = {
  chat: "Início com chat",
  fixo: "Início sem chat",
  analytics: "Analytics",
  menu: "Menu",
};

const CHAT_LABEL: Record<ChatScenario, string> = {
  vazio: "Vazio, com sugestões",
  respondendo: "Respondendo",
  resposta: "Resposta com gráfico, número e tabela",
  recusa: "Recusa por permissão",
  "sem-metrica": "Nenhuma métrica cobre",
  invalida: "Consulta inválida",
  limite: "Limite semanal atingido",
};

const VIEW_LABEL: Record<ViewState, string> = {
  pronto: "Com dados",
  carregando: "Carregando",
  vazio: "Vazio",
  erro: "Erro",
};

function BarSelect<T extends string>(input: {
  label: string;
  value: T;
  options: readonly T[];
  labels: Record<T, string>;
  onChange: (value: T) => void;
}): ReactElement {
  return (
    <span className={styles.barGroup}>
      <span className={styles.barLabel}>{input.label}</span>
      <Select<T>
        items={input.options.map((option) => ({ label: input.labels[option], value: option }))}
        onValueChange={(next) => {
          if (next !== null) input.onChange(next);
        }}
        value={input.value}
      >
        <SelectTrigger aria-label={input.label} className="w-auto" size="sm">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {input.options.map((option) => (
            <SelectItem key={option} label={input.labels[option]} value={option}>
              {input.labels[option]}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </span>
  );
}

function ScenarioControl({
  state,
  onChange,
}: {
  state: WorkshopState;
  onChange: (next: Partial<WorkshopState>) => void;
}): ReactElement | null {
  if (state.surface === "chat")
    return (
      <BarSelect
        label="Cenário"
        labels={CHAT_LABEL}
        onChange={(chat) => onChange({ chat })}
        options={CHAT_SCENARIOS}
        value={state.chat}
      />
    );
  if (state.surface === "menu") return null;
  return (
    <BarSelect
      label="Vistas"
      labels={VIEW_LABEL}
      onChange={(view) => onChange({ view })}
      options={VIEW_STATES}
      value={state.view}
    />
  );
}

export function ControlBar({
  state,
  onChange,
  onReplay,
}: {
  state: WorkshopState;
  onChange: (next: Partial<WorkshopState>) => void;
  onReplay: () => void;
}): ReactElement {
  const refusalNote =
    state.surface === "chat" &&
    state.chat === "recusa" &&
    refusalProfile(state.profile) !== state.profile;
  return (
    <div aria-label="Controles da oficina" className={styles.bar} role="toolbar">
      <span className={styles.barTitle}>
        <FlaskConical aria-hidden="true" className="mr-1 inline size-3.5 align-[-2px]" />
        Oficina do Início · dados fictícios
      </span>
      <SegmentedControl
        aria-label="Alternativa"
        onValueChange={(value) =>
          value && onChange({ alternative: value as WorkshopState["alternative"] })
        }
        size="sm"
        value={state.alternative}
      >
        {ALTERNATIVES.map((alternative) => (
          <SegmentedControlItem key={alternative} value={alternative}>
            {alternative.toUpperCase()}
          </SegmentedControlItem>
        ))}
      </SegmentedControl>
      <BarSelect
        label="Perfil"
        labels={PROFILE_LABEL}
        onChange={(profile) => onChange({ profile })}
        options={PROFILES}
        value={state.profile}
      />
      <BarSelect
        label="Tela"
        labels={SURFACE_LABEL}
        onChange={(surface) => onChange({ surface })}
        options={SURFACES}
        value={state.surface}
      />
      <ScenarioControl onChange={onChange} state={state} />
      {refusalNote ? (
        <span className={styles.barNote}>
          Administração vê tudo: a recusa aparece como Coordenação.
        </span>
      ) : null}
      <span className={styles.barEnd}>
        <Button onClick={onReplay} size="sm" variant="ghost">
          <RotateCcw aria-hidden="true" />
          Repetir animação
        </Button>
        <Button
          aria-label="Ocultar controles"
          onClick={() => onChange({ bar: false })}
          size="icon-sm"
          variant="ghost"
        >
          <EyeOff aria-hidden="true" />
        </Button>
      </span>
    </div>
  );
}
