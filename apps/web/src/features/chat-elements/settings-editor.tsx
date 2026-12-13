"use client";

import type { ChatSettingsValues } from "@lazuli/api";
import { Alert, AlertContent, AlertDescription } from "@lazuli/ui/components/alert";
import { Button } from "@lazuli/ui/components/button";
import { Checkbox } from "@lazuli/ui/components/checkbox";
import { Field } from "@lazuli/ui/components/field";
import { Input } from "@lazuli/ui/components/input";
import { Label } from "@lazuli/ui/components/label";
import { SegmentedControl, SegmentedControlItem } from "@lazuli/ui/components/segmented-control";
import { Textarea } from "@lazuli/ui/components/textarea";
import { useState, type ReactElement } from "react";

import { trpc } from "~/lib/trpc";

import motion from "./motion.module.css";
import { sheetCopy } from "./sheet-copy";

type Role = ChatSettingsValues["allowedRoles"][number];
type Plan = ChatSettingsValues["plans"][number];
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
  initial: ChatSettingsValues & { updatedByName: string | null };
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
  function setPlan(key: string, change: Partial<Plan>): void {
    setDraft({
      ...draft,
      plans: draft.plans.map((plan) => (plan.key === key ? { ...plan, ...change } : plan)),
    });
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
      className="grid gap-4"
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
      <PlansFields
        draft={draft}
        onActive={(activePlanKey) => setDraft({ ...draft, activePlanKey })}
        onPlan={setPlan}
      />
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
                checked={roles.includes(role)}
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

/** The plans: which one the school runs on, and each plan's provisional limits. */
function PlansFields({
  draft,
  onActive,
  onPlan,
}: {
  draft: ChatSettingsValues;
  onActive: (key: string) => void;
  onPlan: (key: string, change: Partial<Plan>) => void;
}): ReactElement {
  return (
    <fieldset className="grid gap-3">
      <legend className="text-caption font-medium text-foreground">{sheetCopy.plans}</legend>
      <Alert role="note" variant="warning">
        <AlertContent>
          <AlertDescription>{sheetCopy.provisional}</AlertDescription>
        </AlertContent>
      </Alert>
      <div className="grid gap-1">
        <span className="text-caption text-muted-foreground">{sheetCopy.activePlan}</span>
        <SegmentedControl
          aria-label={sheetCopy.activePlan}
          onValueChange={(key) => {
            if (key !== null) onActive(key);
          }}
          size="sm"
          value={draft.activePlanKey}
        >
          {draft.plans.map((plan) => (
            <SegmentedControlItem key={plan.key} value={plan.key}>
              {plan.label}
            </SegmentedControlItem>
          ))}
        </SegmentedControl>
      </div>
      {draft.plans.map((plan) => (
        <div className="grid gap-2" key={plan.key}>
          <span className="text-caption font-semibold text-foreground">
            {plan.label}{" "}
            <span className="font-normal text-muted-foreground">
              · {sheetCopy.planModel} {plan.modelId}
            </span>
          </span>
          <div className="grid grid-cols-2 gap-3">
            <TokenField
              label={sheetCopy.windowLimit}
              onChange={(windowLimitTokens) => onPlan(plan.key, { windowLimitTokens })}
              value={plan.windowLimitTokens}
            />
            <TokenField
              label={sheetCopy.weeklyLimit}
              onChange={(weeklyLimitTokens) => onPlan(plan.key, { weeklyLimitTokens })}
              value={plan.weeklyLimitTokens}
            />
          </div>
        </div>
      ))}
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
        min={0}
        onChange={(event) => onChange(Math.max(0, Math.trunc(Number(event.target.value) || 0)))}
        size="sm"
        type="number"
        value={value}
      />
    </Field>
  );
}
