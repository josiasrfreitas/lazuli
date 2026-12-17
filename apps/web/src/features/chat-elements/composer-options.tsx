"use client";

import type { ChatModelId } from "@lazuli/api";
import type { ReactElement } from "react";

import { ChatLimitNotice, type ReachedLimit } from "~/features/chat-usage/chat-notice";
import { ChatUsageButton } from "~/features/chat-usage/usage-button";

import { ModelSelect, modelPriceLabel, type ChatModelOption } from "./model-select";
import motion from "./motion.module.css";

/** The limit notice rises into place above the composer when a limit is reached. */
export function EnteringLimitNotice({ reached }: { reached: ReachedLimit }): ReactElement {
  return (
    <div className={motion.enter}>
      <ChatLimitNotice now={new Date()} reached={reached} />
    </div>
  );
}

/**
 * The composer's options: the person's weekly usage, the model and its relative price. Without
 * `showPrice` the price stays in the model's menu and tooltip only.
 */
export function ModelOptions({
  compact = false,
  models,
  onChange,
  showPrice = true,
  value,
}: {
  compact?: boolean;
  showPrice?: boolean;
  models: ChatModelOption[];
  onChange: (modelId: ChatModelId) => void;
  value: ChatModelId;
}): ReactElement {
  const selected = models.find((model) => model.id === value);
  return (
    <>
      <ChatUsageButton />
      <div className={compact ? "shrink-0" : "w-44 shrink-0"}>
        <ModelSelect compact={compact} models={models} onChange={onChange} value={value} />
      </div>
      {showPrice && selected ? (
        <span className="min-w-0 truncate">{modelPriceLabel(selected)}</span>
      ) : null}
    </>
  );
}
