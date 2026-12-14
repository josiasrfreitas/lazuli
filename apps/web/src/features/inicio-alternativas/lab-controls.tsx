"use client";

import copyPt from "../../i18n/pt";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@lazuli/ui/components/select";
import { SegmentedControl, SegmentedControlItem } from "@lazuli/ui/components/segmented-control";
import { Switch } from "@lazuli/ui/components/switch";
import { useId, type ReactElement } from "react";

import { ALTERNATIVE_LABEL, ALTERNATIVES, type Alternative } from "./compositions";
import { decided, PROFILES, SCENARIOS, type LabState, type Profile } from "./lab-state";
import type { ScenarioKind } from "./scenario-pending";
import styles from "./alternativas.module.css";

/* The laboratory's switch: laboratory tooling, quiet, dashed apart from the page it drives. */

const PROFILE_LABEL: Record<Profile, string> = {
  administracao: copyPt.administration,
  coordenacao: copyPt.coordination,
  secretaria: copyPt.schoolOffice,
};

const SCENARIO_LABEL: Record<ScenarioKind, string> = {
  normal: copyPt.inicioScenarioNormal,
  dense: copyPt.inicioScenarioDense,
  sparse: copyPt.inicioScenarioSparse,
};

function LabeledSelect<T extends string>({
  label,
  value,
  options,
  labels,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly T[];
  labels: Record<T, string>;
  onChange: (value: T) => void;
}): ReactElement {
  const labelId = useId();
  const items = options.map((option) => ({ value: option, label: labels[option] }));
  return (
    <span className={styles.control}>
      <span id={labelId}>{label}</span>
      <span className="w-40">
        <Select<string>
          items={items}
          onValueChange={(next) => {
            const found = options.find((option) => option === next);
            if (found) onChange(found);
          }}
          value={value}
        >
          <SelectTrigger aria-labelledby={labelId} size="sm">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {items.map((item) => (
              <SelectItem key={item.value} value={item.value}>
                {item.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </span>
    </span>
  );
}

export function LabControls({
  state,
  onChange,
  ownPending,
}: {
  state: LabState;
  /** Whether Pendências are the server's for this profile (the person's own), not scenario ones. */
  ownPending: boolean;
  onChange: (next: Partial<LabState>) => void;
}): ReactElement {
  const chatId = useId();
  const conversationId = useId();
  return (
    <div aria-label={copyPt.chatElementsLabControls} className={styles.controls} role="toolbar">
      <span className={styles.controlsTitle}>{copyPt.inicioLabTitleShort}</span>
      <SegmentedControl
        aria-label={copyPt.inicioLabAlternative}
        onValueChange={(next) => {
          const found = ALTERNATIVES.find((option) => option === next);
          if (found) onChange({ alternative: found satisfies Alternative });
        }}
        size="sm"
        value={state.alternative}
      >
        {ALTERNATIVES.map((alternative) => (
          <SegmentedControlItem key={alternative} value={alternative}>
            {ALTERNATIVE_LABEL[alternative]}
          </SegmentedControlItem>
        ))}
      </SegmentedControl>
      <LabeledSelect
        label={copyPt.inicioPreviewViewAs}
        labels={PROFILE_LABEL}
        onChange={(profile) => onChange({ profile })}
        options={PROFILES}
        value={state.profile}
      />
      <label className={styles.control} htmlFor={chatId}>
        <Switch checked={state.chat} id={chatId} onCheckedChange={(chat) => onChange({ chat })} />
        {copyPt.inicioPreviewWithChat}
      </label>
      {state.chat ? (
        <label className={styles.control} htmlFor={conversationId}>
          <Switch
            checked={state.conversation}
            id={conversationId}
            onCheckedChange={(conversation) => onChange({ conversation })}
          />
          {copyPt.inicioLabWithAnswers}
        </label>
      ) : null}
      <LabeledSelect
        label={copyPt.analyticsLabScenario}
        labels={SCENARIO_LABEL}
        onChange={(scenario) => onChange({ scenario })}
        options={SCENARIOS}
        value={state.scenario}
      />
      {decided(state) ? <span className={styles.decided}>{copyPt.inicioLabDecided}</span> : null}
      {state.scenario === "normal" ? null : (
        <span className={styles.scenarioNote}>{copyPt.inicioLabScenarioData}</span>
      )}
      {state.scenario === "normal" && !ownPending ? (
        <span className={styles.scenarioNote}>{copyPt.inicioLabPendingScenario}</span>
      ) : null}
    </div>
  );
}
