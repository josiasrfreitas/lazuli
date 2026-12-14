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
import { Textarea } from "@lazuli/ui/components/textarea";
import { useState, type ReactElement } from "react";

import { trpc } from "~/lib/trpc";

import motion from "./motion.module.css";
import { modelLabel } from "./model-select";
import { sheetCopy } from "./sheet-copy";

type Role = ChatSettingsValues["allowedRoles"][number];

const ROLES = Object.keys(sheetCopy.roles) as Role[];

/** The chat setting, read and saved by a SYSTEM_ADMIN only; mounted once the stored one loaded. */
export function ChatSettingsEditor(): ReactElement {
  const settings = trpc.chat.readSettings.useQuery();
  if (settings.isError)
    return <p className="text-caption text-destructive">{sheetCopy.settingsFailed}</p>;
  if (!settings.data) return <p className="text-caption text-muted-foreground">…</p>;
  return <SettingsForm initial={settings.data} key={String(settings.data.updatedAt)} />;
}

function SettingsForm({
  initial,
}: {
  initial: ChatSettingsValues & {
    sharingAvailable: boolean;
    updatedByName: string | null;
    catalog: ChatModelId[];
  };
}): ReactElement {
  const utils = trpc.useUtils();
  const [draft, setDraft] = useState<ChatSettingsValues>(initial);
  const [people, setPeople] = useState(initial.allowedUserIds.join("\n"));
  const save = trpc.chat.saveSettings.useMutation({
    onSuccess: () => void utils.chat.invalidate(),
  });

  function toggleRole(role: Role, checked: boolean): void {
    const others = draft.allowedRoles.filter((item) => item !== role);
    setDraft({ ...draft, allowedRoles: checked ? [...others, role] : others });
  }
  function submit(): void {
    const allowedUserIds = people
      .split(/\s+/u)
      .map((id) => id.trim())
      .filter((id) => id.length > 0);
    save.mutate({ ...draft, allowedUserIds });
  }

  return (
    <form
      className="grid max-w-xl gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <AccessFields
        onPeople={setPeople}
        onRole={toggleRole}
        people={people}
        roles={draft.allowedRoles}
      />
      <PoolFields draft={draft} change={setDraft} />
      <ModelFields draft={draft} catalog={initial.catalog} change={setDraft} />
      <SharingFields draft={draft} setDraft={setDraft} available={initial.sharingAvailable} />
      <SaveRow
        failed={save.isError}
        pending={save.isPending}
        saved={save.isSuccess}
        updatedByName={initial.updatedByName}
      />
    </form>
  );
}

const failedClass = `text-destructive ${motion.status}`;

function SaveRow({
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

/** Who may use the chat: by role, or individually by staff id. */
function AccessFields({
  roles,
  people,
  onRole,
  onPeople,
}: {
  roles: Role[];
  people: string;
  onRole: (role: Role, checked: boolean) => void;
  onPeople: (people: string) => void;
}): ReactElement {
  return (
    <>
      <fieldset className="grid gap-2">
        <legend className="text-caption font-medium text-foreground">
          {sheetCopy.allowedRoles}
        </legend>
        <div className="flex flex-wrap gap-x-4 gap-y-2">
          {ROLES.map((role) => (
            <label className="flex items-center gap-2 text-caption" key={role}>
              <Checkbox
                disabled={role === "SYSTEM_ADMIN"}
                checked={role === "SYSTEM_ADMIN" || roles.includes(role)}
                onCheckedChange={(checked) => onRole(role, checked)}
                size="sm"
              />
              {roleLabel(role)}
            </label>
          ))}
        </div>
      </fieldset>
      <Field>
        <Label>{sheetCopy.allowedPeople}</Label>
        <Textarea onChange={(event) => onPeople(event.target.value)} rows={2} value={people} />
      </Field>
    </>
  );
}

function roleLabel(role: Role): string {
  return new Map<string, string>(Object.entries(sheetCopy.roles)).get(role) ?? role;
}

const usd = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 4,
});
function PoolFields({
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
function ModelFields({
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

function SharingFields({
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
        Compartilhar tráfego com o provedor
      </label>
      <p className="text-caption text-muted-foreground">
        Desligado: usa o projeto sem treinamento, pede ao provedor que não guarde as respostas e
        cobra todos os tokens. Ligado: usa o projeto com compartilhamento e a cota gratuita diária.
      </p>
      {available ? null : (
        <p className="text-caption">
          Configure a chave do projeto com compartilhamento para ativar.
        </p>
      )}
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
