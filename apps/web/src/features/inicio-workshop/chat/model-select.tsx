"use client";

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@lazuli/ui/components/select";
import type { ReactElement } from "react";

import { modelLabel } from "../../chat-elements/model-select";
import { MODELS } from "../fixtures/chat";

/*
 * The model of the next question, among the offered ones (spike: `chat-elements/model-select.tsx`).
 * Everyone sees the relative consumption of the weekly allowance ("10×"); only Dev sees prices.
 */

type ModelId = (typeof MODELS)[number]["id"];

const relative = new Intl.NumberFormat("pt-BR", { maximumSignificantDigits: 3 });

function consumption(model: (typeof MODELS)[number], showPrice: boolean): string {
  return showPrice ? model.usd : `${relative.format(model.multiplier)}× o consumo do padrão`;
}

export function ModelSelect({
  value,
  onChange,
  showPrice,
}: {
  value: ModelId;
  onChange: (value: ModelId) => void;
  showPrice: boolean;
}): ReactElement {
  return (
    <Select<ModelId>
      items={MODELS.map((model) => ({
        label: `${modelLabel(model.id)} · ${model.multiplier}×`,
        value: model.id,
      }))}
      onValueChange={(next) => {
        if (next !== null) onChange(next);
      }}
      value={value}
    >
      <SelectTrigger aria-label="Modelo" className="w-auto min-w-36" size="sm">
        <SelectValue />
      </SelectTrigger>
      <SelectContent side="top">
        {MODELS.map((model) => (
          <SelectItem
            key={model.id}
            label={`${modelLabel(model.id)} · ${model.multiplier}×`}
            value={model.id}
          >
            <span className="grid">
              <span className="font-semibold">{modelLabel(model.id)}</span>
              <span className="text-caption text-muted-foreground">
                {consumption(model, showPrice)}
              </span>
            </span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export type { ModelId };
