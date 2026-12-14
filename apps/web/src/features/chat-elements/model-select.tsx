"use client";

import type { RouterOutputs } from "@lazuli/api";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@lazuli/ui/components/select";
import type { ReactElement } from "react";

import { formatMessage } from "../../i18n/format-message";
import { elementsCopy } from "./copy";

export type ChatModelOption = RouterOutputs["chat"]["models"][number];

const labels = new Map<string, string>([
  ["gpt-6-luna", "GPT 6.2 Luna"],
  ["gpt-6.2-sol", "GPT 6.2 Sol"],
  ["gpt-6.1-terra", "GPT 6.1 Terra"],
  ["claude-sonnet-5-5", "Claude Sonnet 5.5"],
  ["claude-haiku-5-5", "Claude Haiku 5.5"],
  ["claude-opus-5-5", "Claude Opus 5.5"],
]);
export function modelLabel(id: string, unavailable = false): string {
  const name = labels.get(id) ?? id;
  return unavailable ? name + " · Indisponível" : name;
}

const relative = new Intl.NumberFormat("pt-BR", { maximumSignificantDigits: 3 });
const priceFormatter = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "USD" });

/** `entrada US$ 0,10 · saída US$ 0,50 por 1M tokens`, from the server's price table. */
export function modelPriceLabel(model: ChatModelOption): string {
  if ("multiplier" in model)
    return formatMessage(elementsCopy.relative, relative.format(model.multiplier));
  return formatMessage(
    elementsCopy.prices,
    priceFormatter.format(model.inputUsdPerMillion),
    priceFormatter.format(model.outputUsdPerMillion),
  );
}

/**
 * Picks the model of the next question among the ones the server accepts. Built on the shared
 * `Select`: the upstream Model Selector pattern is a radio `DropdownMenu`, a component this
 * design system does not have, and a single choice among three options is what `Select` is for.
 */
export function ModelSelect({
  models,
  onChange,
  value,
}: {
  models: ChatModelOption[];
  onChange: (modelId: ChatModelOption["id"]) => void;
  value: ChatModelOption["id"];
}): ReactElement {
  return (
    <Select<ChatModelOption["id"]>
      items={models.map((model) => ({
        label: modelLabel(model.id, model.unavailable),
        value: model.id,
      }))}
      onValueChange={(next) => {
        if (next !== null) onChange(next);
      }}
      value={value}
    >
      <SelectTrigger aria-label={elementsCopy.model} size="sm">
        <SelectValue />
      </SelectTrigger>
      <SelectContent side="top">
        {models.map((model) => (
          <SelectItem
            disabled={model.unavailable ?? false}
            key={model.id}
            label={modelLabel(model.id, model.unavailable)}
            value={model.id}
          >
            <span className="grid">
              <span className="font-semibold">{modelLabel(model.id, model.unavailable)}</span>
              <span className="text-caption text-muted-foreground">{modelPriceLabel(model)}</span>
            </span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
