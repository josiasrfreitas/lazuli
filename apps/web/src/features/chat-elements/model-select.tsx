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

import { elementsCopy } from "./copy";

export type ChatModelOption = RouterOutputs["chat"]["models"][number];

const relative = new Intl.NumberFormat("pt-BR", { maximumSignificantDigits: 3 });
const priceFormatter = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "USD" });

/** `entrada US$ 0,10 · saída US$ 0,50 por 1M tokens`, from the server's price table. */
export function modelPriceLabel(model: ChatModelOption): string {
  if ("multiplier" in model)
    return `${elementsCopy.relative} ${relative.format(model.multiplier)}× ${elementsCopy.weekly}`;
  return [
    `${elementsCopy.priceInput} ${priceFormatter.format(model.inputUsdPerMillion)}`,
    `${elementsCopy.priceOutput} ${priceFormatter.format(model.outputUsdPerMillion)} ${elementsCopy.pricePerMillion}`,
  ].join(" · ");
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
      items={models.map((model) => ({ label: model.id, value: model.id }))}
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
          <SelectItem key={model.id} label={model.id} value={model.id}>
            <span className="grid">
              <span className="font-semibold">{model.id}</span>
              <span className="text-caption text-muted-foreground">{modelPriceLabel(model)}</span>
            </span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
