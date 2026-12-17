"use client";

import type { ChatModelId, ChatSettingsValues } from "@lazuli/api";

import { Switch } from "@lazuli/ui/components/switch";
import { Collapsible, CollapsibleContent } from "@lazuli/ui/components/collapsible";
import { DailyAllowance } from "./daily-allowance";
import { Button } from "@lazuli/ui/components/button";
import { Checkbox } from "@lazuli/ui/components/checkbox";
import { Field, FieldDescription } from "@lazuli/ui/components/field";
import { Input } from "@lazuli/ui/components/input";
import { Label } from "@lazuli/ui/components/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectValue,
  SelectTrigger,
} from "@lazuli/ui/components/select";
import { useState, type ReactElement } from "react";

import { trpc } from "~/lib/trpc";

import copyPt from "../../i18n/pt";
import motion from "./motion.module.css";
import { modelLabel } from "./model-select";
import { PeopleAccess } from "./people-access";
import { sheetCopy } from "./sheet-copy";

/** The chat setting, read and saved by a SYSTEM_ADMIN only; mounted once the stored one loaded. */
export function ChatSettingsEditor(): ReactElement {
  const settings = trpc.chat.readSettings.useQuery();
  if (settings.isError)
    return <p className="text-caption text-destructive">{sheetCopy.settingsFailed}</p>;
  if (!settings.data) return <p className="text-caption text-muted-foreground">…</p>;
  // Milliseconds matter: a new version always starts a new draft, never keeps the old people.
  return (
    <SettingsForm initial={settings.data} key={settings.data.updatedAt?.getTime() ?? "first"} />
  );
}

export type StoredChatSettings = ChatSettingsValues & {
  sharingAvailable: boolean;
  updatedAt: Date | null;
  updatedByName: string | null;
  catalog: ChatModelId[];
};

/** One draft of the whole setting, saved against the version it started from. */
export function useChatSettingsDraft(initial: StoredChatSettings): {
  draft: ChatSettingsValues;
  setDraft: (values: ChatSettingsValues) => void;
  submit: (onSaved?: () => void) => void;
  pending: boolean;
  saved: boolean;
  stale: boolean;
  failed: boolean;
} {
  const utils = trpc.useUtils();
  const [draft, setDraft] = useState<ChatSettingsValues>(initial);
  const save = trpc.chat.saveSettings.useMutation({
    // Stays pending until the new version arrives, so the next save never starts from the old one.
    onSuccess: () => utils.chat.invalidate(),
  });

  const stale = save.error?.data?.code === "CONFLICT";
  return {
    draft,
    setDraft,
    submit: (onSaved) =>
      save.mutate(
        { ...draft, updatedAt: initial.updatedAt },
        // Before the new version arrives, because it starts a new draft and drops this one.
        onSaved && { onSuccess: onSaved },
      ),
    pending: save.isPending,
    saved: save.isSuccess,
    stale,
    failed: save.isError && !stale,
  };
}

/** Someone saved first: the person chooses when to give up the draft for the newer version. */
export function StaleNotice({ onLoad }: { onLoad: () => void }): ReactElement {
  return (
    <div className={`flex flex-wrap items-center gap-2 ${motion.status}`} role="alert">
      <span className="text-caption text-destructive">{sheetCopy.saveStale}</span>
      <Button onClick={onLoad} size="sm" type="button" variant="secondary">
        {sheetCopy.loadCurrent}
      </Button>
    </div>
  );
}

function SettingsForm({ initial }: { initial: StoredChatSettings }): ReactElement {
  const utils = trpc.useUtils();
  const { draft, setDraft, submit, pending, saved, stale, failed } = useChatSettingsDraft(initial);
  return (
    <form
      className="grid max-w-xl gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <PeopleAccess
        chosen={draft.allowedUserIds}
        onChange={(allowedUserIds) => setDraft({ ...draft, allowedUserIds })}
        saved={initial.allowedUserIds}
      />
      <PoolFields draft={draft} change={setDraft} />
      <ModelFields draft={draft} catalog={initial.catalog} change={setDraft} />
      <SharingFields draft={draft} setDraft={setDraft} available={initial.sharingAvailable} />
      {stale ? <StaleNotice onLoad={() => void utils.chat.readSettings.invalidate()} /> : null}
      <SaveRow
        failed={failed}
        pending={pending}
        saved={saved}
        updatedByName={initial.updatedByName}
      />
    </form>
  );
}

const failedClass = `text-destructive ${motion.status}`;

export function SaveRow({
  pending,
  saved,
  failed,
  updatedByName,
}: {
  pending: boolean;
  saved: boolean;
  failed: boolean;
  updatedByName: string | null;
}): ReactElement {
  return (
    <div className="flex items-center gap-3">
      <Button disabled={pending} size="sm" type="submit">
        {sheetCopy.save}
      </Button>
      <span aria-live="polite" className="text-caption text-muted-foreground">
        {/* Each status is its own element, so a new one fades in instead of replacing text. */}
        {saved ? (
          <span className={motion.status} key="saved">
            {sheetCopy.saved}
          </span>
        ) : null}
        {failed ? (
          <span className={failedClass} key="failed">
            {sheetCopy.saveFailed}
          </span>
        ) : null}
        {!saved && !failed && updatedByName ? (
          <span className={motion.status} key="updated">
            {sheetCopy.updatedBy} {updatedByName}
          </span>
        ) : null}
      </span>
    </div>
  );
}

const usd = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 4,
});
export function PoolFields({
  draft,
  change,
}: {
  draft: ChatSettingsValues;
  change: (values: ChatSettingsValues) => void;
}): ReactElement {
  return (
    <fieldset className={`grid gap-3 text-caption ${motion.enter}`}>
      <Field>
        <Label>{sheetCopy.pool}</Label>
        <Input
          required
          type="number"
          min="0.01"
          max="1000"
          step="0.01"
          size="sm"
          value={draft.monthlyPoolUsd}
          onChange={(event) => change({ ...draft, monthlyPoolUsd: Number(event.target.value) })}
        />
        <FieldDescription>{sheetCopy.reservation}</FieldDescription>
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field>
          <Label>{sheetCopy.month}</Label>
          <Input
            type="month"
            size="sm"
            value={draft.overrideMonth ?? ""}
            onChange={(event) =>
              change({
                ...draft,
                overrideMonth: event.target.value || null,
                overridePoolUsd: event.target.value ? draft.overridePoolUsd : null,
              })
            }
          />
        </Field>
        <Field>
          <Label>{sheetCopy.override}</Label>
          <Input
            type="number"
            required
            disabled={!draft.overrideMonth}
            min={0}
            max="1000"
            step="0.01"
            size="sm"
            value={draft.overridePoolUsd ?? ""}
            onChange={(event) =>
              change({
                ...draft,
                overridePoolUsd: event.target.value ? Number(event.target.value) : null,
              })
            }
          />
        </Field>
      </div>
      <PoolSummary />
    </fieldset>
  );
}
function PoolSummary(): ReactElement | null {
  const data = trpc.chat.readSettings.useQuery().data;
  if (!data) return null;
  const amounts = data.amounts;
  return (
    <div className={motion.status} key={amounts.week.limitUsd}>
      <p className="font-semibold">{sheetCopy.current}</p>
      <PoolBalance provider="OpenAI" month={amounts.month} />
      <PoolBalance provider="Anthropic" month={data.anthropicMonth} />

      <p>
        OpenAI · {amounts.people} {sheetCopy.people} · {usd.format(amounts.shareUsd)}{" "}
        {sheetCopy.monthly} · {usd.format(amounts.week.limitUsd)} {sheetCopy.weekly}
      </p>
    </div>
  );
}
function PoolBalance({
  provider,
  month,
}: {
  provider: string;
  month: { limitUsd: number; estimatedCostUsd: number };
}): ReactElement {
  return (
    <p className="tabular-nums">
      {provider} · {usd.format(Math.max(0, month.limitUsd - month.estimatedCostUsd))}{" "}
      {sheetCopy.remaining} {usd.format(month.limitUsd)}
    </p>
  );
}
export function ModelFields({
  draft,
  catalog,
  change,
}: {
  draft: ChatSettingsValues;
  catalog: ChatModelId[];
  change: (values: ChatSettingsValues) => void;
}): ReactElement {
  const { offeredModelIds, defaultModelId } = draft;
  const choices = offeredModelIds.filter((id) => catalog.includes(id));
  return (
    <fieldset className={`grid gap-2 text-caption ${motion.enter}`}>
      <legend>{sheetCopy.models}</legend>
      <div className="flex flex-wrap gap-3">
        {catalog.map((id) => (
          <label key={id} className="flex items-center gap-2">
            <Checkbox
              size="sm"
              checked={offeredModelIds.includes(id)}
              disabled={id === defaultModelId}
              onCheckedChange={(checked) =>
                change({
                  ...draft,
                  offeredModelIds: checked
                    ? [...offeredModelIds, id]
                    : offeredModelIds.filter((item) => item !== id),
                })
              }
            />
            {modelLabel(id)}
          </label>
        ))}
      </div>
      <Field>
        <Label>{sheetCopy.defaultModel}</Label>
        <Select<ChatModelId>
          items={choices.map((id) => ({ value: id, label: modelLabel(id) }))}
          value={defaultModelId}
          onValueChange={(value) => {
            if (value) change({ ...draft, defaultModelId: value });
          }}
        >
          <SelectTrigger aria-label={sheetCopy.defaultModel} size="sm">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {choices.map((id) => (
              <SelectItem key={id} value={id} label={modelLabel(id)}>
                {modelLabel(id)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
    </fieldset>
  );
}

function TokenField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
}): ReactElement {
  return (
    <Field>
      <Label>{label}</Label>
      <Input
        inputMode="numeric"
        max="100000000"
        min={0}
        onChange={(event) => onChange(Math.max(0, Math.trunc(Number(event.target.value) || 0)))}
        size="sm"
        type="number"
        value={value}
      />
    </Field>
  );
}

export function SharingFields({
  draft,
  setDraft,
  available,
}: {
  draft: ChatSettingsValues;
  setDraft: (values: ChatSettingsValues) => void;
  available: boolean;
}): ReactElement {
  return (
    <Collapsible open={draft.shareTraffic} className="grid gap-2">
      <label className="flex items-center gap-2 text-caption font-medium">
        <Switch
          checked={draft.shareTraffic}
          disabled={!available && !draft.shareTraffic}
          onCheckedChange={(shareTraffic) => setDraft({ ...draft, shareTraffic })}
        />
        {copyPt.lapisSharingLabel}
      </label>
      <p className="text-caption text-muted-foreground">{copyPt.lapisSharingHint}</p>
      {available ? null : <p className="text-caption">{copyPt.lapisSharingUnavailable}</p>}
      <CollapsibleContent motion="fade">
        <div className="grid gap-3">
          <h3 className="text-caption font-semibold">{sheetCopy.allowanceTitle}</h3>
          <DailyAllowance />
          <div className="grid grid-cols-2 gap-3">
            <TokenField
              label={sheetCopy.complimentaryLarger}
              onChange={(complimentaryLargerDailyTokens) =>
                setDraft({ ...draft, complimentaryLargerDailyTokens })
              }
              value={draft.complimentaryLargerDailyTokens}
            />
            <TokenField
              label={sheetCopy.complimentarySmaller}
              onChange={(complimentarySmallerDailyTokens) =>
                setDraft({ ...draft, complimentarySmallerDailyTokens })
              }
              value={draft.complimentarySmallerDailyTokens}
            />
          </div>
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}
