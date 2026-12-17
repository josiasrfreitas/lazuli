"use client";

import type { RouterOutputs } from "@lazuli/api";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@lazuli/ui/components/select";
import { cn } from "@lazuli/ui/lib/utils";
import { Sparkles } from "lucide-react";
import type { ReactElement } from "react";

import { formatMessage } from "../../i18n/format-message";
import { byProvider, modelProvider, providerNames } from "../chat-usage/provider";
import { ProviderIcon } from "../chat-usage/provider-icon";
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

/** The models under their provider's name, in the order the server gives; one provider needs none. */
function ModelItems({ models }: { models: ChatModelOption[] }): ReactElement {
  const groups = (["openai", "anthropic"] as const)
    .map((provider) => ({
      provider,
      offered: models.filter((model) => modelProvider(model.id) === provider),
    }))
    .filter((group) => group.offered.length > 0);
  if (groups.length < 2) return <>{models.map((model) => modelItem(model))}</>;
  return (
    <>
      {groups.map(({ provider, offered }) => (
        <SelectGroup className="not-first:mt-1" key={provider}>
          <SelectLabel>
            <span className="flex items-center gap-1.5">
              <ProviderIcon provider={provider} />
              {byProvider(providerNames, provider)}
            </span>
          </SelectLabel>
          {offered.map((model) => modelItem(model))}
        </SelectGroup>
      ))}
    </>
  );
}

function modelItem(model: ChatModelOption): ReactElement {
  return (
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
  );
}

/**
 * Picks the model of the next question among the ones the server accepts. Built on the shared
 * `Select`: the upstream Model Selector pattern is a radio `DropdownMenu`, a component this
 * design system does not have, and a single choice among three options is what `Select` is for.
 */
export function ModelSelect({
  compact = false,
  models,
  onChange,
  value,
}: {
  /** Without the field's frame and, on a narrow screen, only its icon; the menu is the same. */
  compact?: boolean;
  models: ChatModelOption[];
  onChange: (modelId: ChatModelOption["id"]) => void;
  value: ChatModelOption["id"];
}): ReactElement {
  const selected = models.find((model) => model.id === value);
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
      <SelectTrigger
        aria-label={elementsCopy.model}
        size="sm"
        title={selected ? `${modelLabel(selected.id)} · ${modelPriceLabel(selected)}` : undefined}
        variant={compact ? "quiet" : "field"}
      >
        {compact ? <Sparkles aria-hidden="true" className="size-4 sm:hidden" /> : null}
        <span className={cn("min-w-0 flex-1 truncate", compact && "max-sm:sr-only")}>
          <SelectValue />
        </span>
      </SelectTrigger>
      <SelectContent side="top">
        <ModelItems models={models} />
      </SelectContent>
    </Select>
  );
}
