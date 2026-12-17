"use client";
import copyPt from "../../i18n/pt";
import { useState, type ReactElement, type ReactNode } from "react";
import {
  Button,
  InlineSkeleton,
  SegmentedControl,
  SegmentedControlItem,
  Tabs,
  TabsList,
  TabsPanel,
  TabsTab,
} from "@lazuli/ui";
import { parseAsStringLiteral, useQueryState } from "nuqs";

import motion from "~/features/chat-elements/motion.module.css";
import { OwnVersion } from "~/features/chat-elements/own-version";
import { PeopleAccess } from "~/features/chat-elements/people-access";
import {
  ModelFields,
  PoolFields,
  SharingFields,
  StaleNotice,
  useChatSettingsDraft,
  type StoredChatSettings,
} from "~/features/chat-elements/settings-editor";
import { sheetCopy } from "~/features/chat-elements/sheet-copy";
import { UsageSessions } from "~/features/chat-elements/usage-sessions";
import { ChatUsageTotals } from "~/features/chat-elements/usage-totals";
import { ChatUsageTable } from "~/features/chat-lab/usage-table";
import { trpc } from "~/lib/trpc";

import styles from "./settings-home.module.css";

/** By how often each is needed: who uses it first, the provider's setup last. */
const PARTS = ["acesso", "orcamento", "consumo", "modelos"] as const;
type Part = (typeof PARTS)[number];
const PART_LABELS: Record<Part, string> = {
  acesso: copyPt.access,
  orcamento: copyPt.lapisPartBudget,
  consumo: copyPt.lapisPartUsage,
  modelos: copyPt.lapisPartModels,
};

const USAGE_VIEWS = {
  person: { label: copyPt.lapisUsageByPerson, Content: ChatUsageTotals },
  day: { label: copyPt.lapisUsageByDay, Content: ChatUsageTable },
  sessions: { label: copyPt.lapisUsageSessions, Content: UsageSessions },
} as const;
type UsageView = keyof typeof USAGE_VIEWS;
const USAGE_ORDER = ["person", "day", "sessions"] as const satisfies readonly UsageView[];

/** One table at a time. */
function UsagePart(): ReactElement {
  const [view, setView] = useState<UsageView>("person");
  const { Content } = USAGE_VIEWS[view];
  return (
    <div className="grid gap-4">
      <SegmentedControl
        aria-label={copyPt.lapisUsageView}
        onValueChange={(value) => {
          const chosen = USAGE_ORDER.find((option) => option === value);
          if (chosen) setView(chosen);
        }}
        size="sm"
        value={view}
      >
        {USAGE_ORDER.map((option) => (
          <SegmentedControlItem key={option} value={option}>
            {USAGE_VIEWS[option].label}
          </SegmentedControlItem>
        ))}
      </SegmentedControl>
      <div className={motion.enter} key={view}>
        <Content />
      </div>
    </div>
  );
}

function FormPart({ part, children }: { part: Part; children: ReactNode }): ReactElement {
  // Kept mounted: the three parts are one draft, saved together.
  return (
    <TabsPanel
      keepMounted
      render={<div className={`${styles.part} ${styles.fields}`} data-part={part} />}
      value={part}
    >
      {children}
    </TabsPanel>
  );
}

/** The browser cannot point at a field in a closed part, so its part opens before the message. */
function useInvalidPart(openPart: (part: Part) => void): (form: HTMLFormElement) => boolean {
  return (form) => {
    const field = [...form.querySelectorAll("input")].find((input) => !input.checkValidity());
    if (!field) return false;
    const owner = field.closest<HTMLElement>("[data-part]")?.dataset.part;
    const part = PARTS.find((candidate) => candidate === owner);
    if (part) openPart(part);
    requestAnimationFrame(() => requestAnimationFrame(() => field.reportValidity()));
    return true;
  };
}

function SaveStatus({
  dirty,
  failed,
  saved,
  updatedByName,
}: {
  dirty: boolean;
  failed: boolean;
  saved: boolean;
  updatedByName: string | null;
}): ReactElement | null {
  if (failed)
    return (
      <span className={`text-destructive ${motion.status}`} key="failed">
        {sheetCopy.saveFailed}
      </span>
    );
  if (dirty)
    return (
      <span className={motion.status} key="dirty">
        {copyPt.lapisUnsavedChanges}
      </span>
    );
  if (saved)
    return (
      <span className={motion.status} key="saved">
        {sheetCopy.saved}
      </span>
    );
  return updatedByName ? (
    <span className={motion.status} key="updated">
      {sheetCopy.updatedBy} {updatedByName}
    </span>
  ) : null;
}

function LapisForm({
  initial,
  part,
  openPart,
  saved,
  onSaved,
}: {
  initial: StoredChatSettings;
  part: Part;
  openPart: (part: Part) => void;
  saved: boolean;
  onSaved: () => void;
}): ReactElement {
  const { draft, setDraft, submit, pending, stale, failed } = useChatSettingsDraft(initial);
  const [baseline] = useState(initial);
  const showInvalid = useInvalidPart(openPart);
  const dirty = JSON.stringify(draft) !== JSON.stringify(baseline);
  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (!pending && !showInvalid(event.currentTarget)) submit(onSaved);
      }}
    >
      <FormPart part="acesso">
        <OwnVersion simulating={false} />
        <PeopleAccess
          chosen={draft.allowedUserIds}
          onChange={(allowedUserIds) => setDraft({ ...draft, allowedUserIds })}
          saved={initial.allowedUserIds}
        />
      </FormPart>
      <FormPart part="orcamento">
        <PoolFields change={setDraft} draft={draft} />
      </FormPart>
      <FormPart part="modelos">
        <ModelFields catalog={initial.catalog} change={setDraft} draft={draft} />
        <SharingFields available={initial.sharingAvailable} draft={draft} setDraft={setDraft} />
      </FormPart>
      {part !== "consumo" || dirty ? (
        <div className={styles.saveBar}>
          {stale ? <StaleNotice /> : null}
          <span aria-live="polite" className="mr-auto text-caption text-muted-foreground">
            <SaveStatus
              dirty={dirty}
              failed={failed}
              saved={saved}
              updatedByName={initial.updatedByName}
            />
          </span>
          {dirty ? (
            <span className={motion.status}>
              <Button
                disabled={pending}
                onClick={() => setDraft(baseline)}
                size="sm"
                type="button"
                variant="ghost"
              >
                {copyPt.discard}
              </Button>
            </span>
          ) : null}
          <Button disabled={!dirty} loading={pending} size="sm" type="submit">
            {sheetCopy.save}
          </Button>
        </div>
      ) : null}
    </form>
  );
}

function LapisLoading(): ReactElement {
  return (
    <div aria-busy="true" className={`${styles.part} ${styles.fields}`}>
      <InlineSkeleton className="h-6 w-56" />
      <InlineSkeleton shape="block" className="h-9 w-full" />
      <InlineSkeleton shape="block" className="h-9 w-full" />
    </div>
  );
}

/** Lápis for the SYSTEM_ADMIN: access, budget, usage and models, one part at a time. */
export function LapisSection(): ReactElement {
  const [part, setPart] = useQueryState("parte", parseAsStringLiteral(PARTS).withDefault("acesso"));
  const settings = trpc.chat.readSettings.useQuery();
  const [saved, setSaved] = useState(false);
  const openPart = (next: Part): void => {
    setSaved(false);
    void setPart(next);
  };
  const stored = settings.data;
  return (
    <div className={styles.lapis}>
      <div>
        <h2 className={styles.heading}>{copyPt.assistantName}</h2>
        <p className={styles.hint}>{copyPt.lapisSectionHint}</p>
      </div>
      <Tabs
        onValueChange={(value) => {
          const next = PARTS.find((candidate) => candidate === value);
          if (next) openPart(next);
        }}
        size="sm"
        value={part}
        variant="underline"
      >
        <TabsList aria-label={copyPt.lapisPartsLabel}>
          {PARTS.map((candidate) => (
            <TabsTab key={candidate} value={candidate}>
              {PART_LABELS[candidate]}
            </TabsTab>
          ))}
        </TabsList>
        <div className={`${styles.card} ${styles.parts}`} data-wide={part === "consumo"}>
          <TabsPanel render={<div className={styles.part} />} value="consumo">
            <UsagePart />
          </TabsPanel>
          {settings.isError ? (
            <p className={`${styles.part} text-caption text-destructive`}>
              {sheetCopy.settingsFailed}
            </p>
          ) : null}
          {settings.isPending ? <LapisLoading /> : null}
          {stored ? (
            // Milliseconds matter: a new version always starts a new draft.
            <LapisForm
              initial={stored}
              key={stored.updatedAt?.getTime() ?? "first"}
              onSaved={() => setSaved(true)}
              openPart={openPart}
              part={part}
              saved={saved}
            />
          ) : null}
        </div>
      </Tabs>
    </div>
  );
}
