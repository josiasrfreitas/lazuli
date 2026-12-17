import { useMemo, useState, type FormEvent, type ReactElement } from "react";

import { ChevronDown, X } from "lucide-react";

import {
  Badge,
  Button,
  Checkbox,
  cn,
  Field,
  Input,
  Label,
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
  SearchSelect,
  SegmentedControl,
  SegmentedControlItem,
} from "@lazuli/ui";
import { exitRiskReasonLabels } from "@lazuli/validators";

import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import { maskDateBR, parseDateBR } from "~/lib/masks";
import { useDecide } from "./commands";
import { counted, fullDate, type Person } from "./model";

type ReasonCode = keyof typeof exitRiskReasonLabels;
const REASONS = Object.entries(exitRiskReasonLabels) as [ReasonCode, string][];
const INFORMANTS = [copyPt.student, copyPt.family, copyPt.renewalTeam];
const MIN_LETTERS = 2;

const plain = (text: string): string =>
  text
    .normalize("NFD")
    .replaceAll(/\p{Diacritic}/gu, "")
    .toLowerCase();

/** One end date for everyone, or nothing when contracts end on different days. */
function sharedEnd(people: readonly Person[]): string {
  const ends = new Set(people.map((person) => person.finance?.contractEnd ?? ""));
  const [end = ""] = ends;
  return ends.size === 1 && end ? fullDate(end) : "";
}

/** Who can leave from here: not yet leaving, not published, before the semester starts. */
export const mayLeave = (person: Person): boolean =>
  !person.exit && person.finishing !== "done" && person.exitFlow === "central";

function PeoplePicker({
  people,
  pool,
  setPeople,
}: {
  people: readonly Person[];
  pool: readonly Person[];
  setPeople: (people: Person[]) => void;
}): ReactElement {
  const [query, setQuery] = useState("");
  const options = useMemo(() => {
    const wanted = plain(query.trim());
    if (wanted.length < MIN_LETTERS) return [];
    const taken = new Set(people.map((person) => person.id));
    return pool
      .filter((person) => !taken.has(person.id) && plain(person.name).includes(wanted))
      .slice(0, 6)
      .map((person) => ({ id: person.id, label: person.name }));
  }, [people, pool, query]);
  return (
    <div className="grid gap-2">
      <SearchSelect
        emptyMessage={copyPt.renewalNobodyFound}
        minQueryLength={MIN_LETTERS}
        name="leaving"
        onClear={() => setQuery("")}
        onQueryChange={setQuery}
        onSelect={({ id }) => {
          setQuery("");
          const found = pool.find((person) => person.id === id);
          if (found) setPeople([...people, found]);
        }}
        options={options}
        placeholder={copyPt.renewalIncludeStudent}
        query={query}
        showSearchIcon
        size="sm"
        value={null}
      />
      {people.length > 0 && (
        <ul className="grid max-h-28 grid-cols-[minmax(0,1fr)] overflow-y-auto">
          {people.map((person) => (
            <li key={person.id} className="lz-arrive flex h-8 items-center justify-between gap-2">
              <span className="truncate text-control" translate="no">
                {person.name}
              </span>
              <Button
                aria-label={formatMessage(copyPt.renewalRemove, person.name)}
                onClick={() => setPeople(people.filter((item) => item.id !== person.id))}
                size="icon-sm"
                variant="ghost"
              >
                <X aria-hidden="true" />
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Pills({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly (readonly [string, string])[];
  value: string | null;
  onChange: (value: string | null) => void;
}): ReactElement {
  return (
    <div className="grid gap-1.5">
      <span className="text-caption font-medium">{label}</span>
      <SegmentedControl
        aria-label={label}
        onValueChange={(next) => onChange((next as string | null) || null)}
        size="sm"
        value={value}
        wrap
      >
        {options.map(([id, text]) => (
          <SegmentedControlItem key={id} value={id}>
            {text}
          </SegmentedControlItem>
        ))}
      </SegmentedControl>
    </div>
  );
}

type Draft = {
  reasonCode: ReasonCode | null;
  reason: string;
  lastDay: string;
  informedBy: string | null;
  pending: string;
  signed: boolean;
};

function draftFor(people: readonly Person[], existing: Person | undefined): Draft {
  const exit = existing?.exit;
  return {
    reasonCode: exit?.reasonCode ?? null,
    reason: exit?.reason ?? "",
    lastDay: exit?.lastDay ? fullDate(exit.lastDay) : sharedEnd(people),
    informedBy: exit?.informedBy ?? null,
    pending: exit?.pending ?? "",
    signed: exit?.signed ?? false,
  };
}

function ExitForm({
  start,
  pool,
  existing,
  semesterId,
  onDone,
}: {
  start: readonly Person[];
  pool: readonly Person[];
  /** Completing an exit already recorded, without undoing it. */
  existing?: Person | undefined;
  semesterId: string;
  onDone: () => void;
}): ReactElement {
  const { run, busy } = useDecide(semesterId);
  const [people, setPeople] = useState<Person[]>([...start]);
  const [draft, setDraft] = useState(() => draftFor(start, existing));
  const [details, setDetails] = useState(existing !== undefined);
  const [tried, setTried] = useState(false);
  const set = (patch: Partial<Draft>): void => setDraft((now) => ({ ...now, ...patch }));
  const iso = parseDateBR(draft.lastDay);
  const early =
    iso !== null &&
    people.some((person) => person.finance?.contractEnd && iso < person.finance.contractEnd);
  const submit = (event: FormEvent): void => {
    event.preventDefault();
    setTried(true);
    if (people.length === 0 || iso === null) return;
    const fields = {
      reasonCode: draft.reasonCode,
      reason: draft.reason.trim() || null,
      lastDay: iso,
      informedBy: draft.informedBy,
      pending: draft.pending.trim(),
      signed: draft.signed,
      selection: people.map(({ id, version }) => ({ id, version })),
    };
    const done = existing
      ? copyPt.renewalExitCompleted
      : counted(people.length, [copyPt.renewalActLeft, copyPt.renewalManyLeft]);
    void run({ action: existing ? "completeExit" : "exit", ...fields }, done).then(
      (changed) => changed && onDone(),
    );
  };
  return (
    <form className="grid gap-4" noValidate onSubmit={submit}>
      {!existing && <PeoplePicker people={people} pool={pool} setPeople={setPeople} />}
      <Pills
        label={copyPt.reason}
        onChange={(code) => set({ reasonCode: code as ReasonCode | null })}
        options={REASONS}
        value={draft.reasonCode}
      />
      <Input
        aria-label={copyPt.renewalTellReason}
        autoComplete="off"
        name="reason"
        onChange={(event) => set({ reason: event.currentTarget.value })}
        placeholder={copyPt.renewalTellReason}
        size="sm"
        value={draft.reason}
      />
      <div className="flex items-end gap-3">
        <Field className="w-36">
          <Label>{copyPt.renewalLastDay}</Label>
          <Input
            aria-invalid={tried && iso === null}
            autoComplete="off"
            inputMode="numeric"
            name="lastDay"
            onChange={(event) => set({ lastDay: maskDateBR(event.currentTarget.value) })}
            placeholder={copyPt.ddMmYyyyLabel}
            size="sm"
            value={draft.lastDay}
          />
        </Field>
        {early && (
          <span className="lz-arrive flex h-8 items-center">
            <Badge variant="warning">{copyPt.renewalGoesToTermination}</Badge>
          </span>
        )}
        {tried && iso === null && (
          <span className="lz-arrive flex h-8 items-center text-caption text-destructive">
            {copyPt.renewalAskLastDay}
          </span>
        )}
      </div>
      {details && (
        <div className="lz-arrive grid gap-4">
          <Pills
            label={copyPt.renewalInformedBy}
            onChange={(informedBy) => set({ informedBy })}
            options={INFORMANTS.map((name) => [name, name] as const)}
            value={draft.informedBy}
          />
          <Field>
            <Label>{copyPt.pendingItems}</Label>
            <Input
              autoComplete="off"
              name="pending"
              onChange={(event) => set({ pending: event.currentTarget.value })}
              placeholder={copyPt.renewalPendingHint}
              size="sm"
              value={draft.pending}
            />
          </Field>
          <label className="flex items-center gap-2 text-control">
            <Checkbox checked={draft.signed} onCheckedChange={(signed) => set({ signed })} />
            {copyPt.renewalSignedDocument}
          </label>
        </div>
      )}
      <div className="flex items-center justify-between">
        <Button
          aria-expanded={details}
          onClick={() => setDetails(!details)}
          size="inline"
          variant="text"
        >
          {copyPt.details}
          <ChevronDown
            aria-hidden="true"
            className={cn(
              "transition-transform duration-base motion-reduce:transition-none",
              details && "rotate-180",
            )}
          />
        </Button>
        <Button disabled={busy || people.length === 0} size="sm" type="submit">
          {people.length > 1 ? formatMessage(copyPt.formatRecord, people.length) : copyPt.record2}
        </Button>
      </div>
    </form>
  );
}

/** The exit agreement, the same at every level and for one or many people. */
export function ExitPopover({
  people,
  pool,
  semesterId,
  existing,
  onDone,
  side = "bottom",
}: {
  people: readonly Person[];
  /** Who else may be added from here. */
  pool: readonly Person[];
  semesterId: string;
  existing?: Person;
  onDone?: () => void;
  side?: "bottom" | "top";
}): ReactElement {
  const [open, setOpen] = useState(false);
  return (
    <Popover onOpenChange={setOpen} open={open}>
      <PopoverTrigger render={<Button size="sm" variant="secondary" />}>
        {existing ? copyPt.renewalCompleteExit : copyPt.renewalRecordExit}
      </PopoverTrigger>
      <PopoverContent
        align="end"
        className="grid w-112 max-w-[calc(100vw-2rem)] grid-cols-[minmax(0,1fr)] gap-3"
        side={side}
        size="lg"
      >
        <PopoverTitle>{copyPt.renewalExitAgreement}</PopoverTitle>
        <ExitForm
          existing={existing}
          onDone={() => {
            setOpen(false);
            onDone?.();
          }}
          pool={pool.filter(mayLeave)}
          semesterId={semesterId}
          start={people}
        />
      </PopoverContent>
    </Popover>
  );
}
