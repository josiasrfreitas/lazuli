"use client";

import { useState, type ReactElement } from "react";

import { Plus, Settings2, X } from "lucide-react";

import {
  Button,
  Field,
  Input,
  Label,
  SegmentedControl,
  SegmentedControlItem,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Sheet,
  SheetBackdrop,
  SheetBody,
  SheetContent,
  SheetHeader,
  SheetPortal,
  SheetTitle,
  SheetTrigger,
} from "@lazuli/ui";

import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import { trpc } from "~/lib/trpc";
import { useFailure } from "./commands";
import type { Board } from "./model";

type Settings = Board["settings"];
type Criteria = Settings["criteria"];
type Id = "grade" | "attendance" | "installment" | "material";
type Mode = Criteria[Id];
const IDS: readonly Id[] = ["grade", "attendance", "installment", "material"];
const MAX_MINIMUM = 50;

const labelOf = (id: Id, criteria: Criteria): string =>
  ({
    grade: formatMessage(copyPt.renewalGradeBelow, criteria.gradeFloor),
    attendance: formatMessage(copyPt.renewalAttendanceBelow, criteria.attendanceFloor),
    installment: copyPt.renewalLateInstallment,
    material: copyPt.renewalNoMaterial,
  })[id];

/** Each change is saved as it happens, against the version read; a conflict reloads the page. */
function useConfigure(
  semesterId: string,
  settings: Settings,
): { busy: boolean; save: (next: { criteria?: Criteria; minimum?: number }) => void } {
  const utils = trpc.useUtils();
  const failure = useFailure(copyPt.renewalCriteriaChanged);
  const mutation = trpc.semesterOrganization.central.configure.useMutation({
    onSuccess: () => void utils.semesterOrganization.central.invalidate(),
    onError: failure,
  });
  return {
    busy: mutation.isPending,
    save: (next: { criteria?: Criteria; minimum?: number }): void =>
      mutation.mutate({
        semesterId,
        version: settings.version,
        previousMinimum: settings.minimum,
        minimum: next.minimum ?? settings.minimum,
        criteria: next.criteria ?? settings.criteria,
      }),
  };
}

function Minimum({
  settings,
  busy,
  save,
}: {
  settings: Settings;
  busy: boolean;
  save: (minimum: number) => void;
}): ReactElement {
  const [typed, setTyped] = useState(String(settings.minimum));
  const value = Number(typed);
  const valid = Number.isInteger(value) && value >= 1 && value <= MAX_MINIMUM;
  const commit = (): void => {
    if (valid && value !== settings.minimum) save(value);
    else if (!valid) setTyped(String(settings.minimum));
  };
  return (
    <Field className="w-40">
      <Label htmlFor="renewal-minimum">{copyPt.renewalMinimumPerRoom}</Label>
      <Input
        aria-invalid={!valid}
        autoComplete="off"
        disabled={busy}
        id="renewal-minimum"
        inputMode="numeric"
        name="minimum"
        onBlur={commit}
        onChange={(event) => setTyped(event.currentTarget.value.replaceAll(/\D/gu, "").slice(0, 2))}
        onKeyDown={(event) => {
          if (event.key === "Enter") event.currentTarget.blur();
        }}
        size="sm"
        value={typed}
      />
    </Field>
  );
}

function CriteriaList({
  settings,
  semesterId,
}: {
  settings: Settings;
  semesterId: string;
}): ReactElement {
  const { busy, save } = useConfigure(semesterId, settings);
  const { criteria } = settings;
  const used = IDS.filter((id) => criteria[id] !== "off");
  const free = IDS.filter((id) => criteria[id] === "off");
  const set = (id: Id, mode: Mode): void => save({ criteria: { ...criteria, [id]: mode } });
  return (
    <SheetBody className="grid content-start gap-6 pt-6">
      <ul className="grid gap-2">
        {used.map((id) => (
          <li key={id} className="lz-arrive flex h-10 items-center gap-2">
            <span className="min-w-0 flex-1 text-control">{labelOf(id, criteria)}</span>
            <SegmentedControl
              aria-label={labelOf(id, criteria)}
              disabled={busy}
              onValueChange={(mode) => mode && mode !== criteria[id] && set(id, mode as Mode)}
              size="sm"
              value={criteria[id]}
            >
              <SegmentedControlItem value="warn">{copyPt.renewalWarns}</SegmentedControlItem>
              <SegmentedControlItem value="hold">{copyPt.renewalHolds}</SegmentedControlItem>
            </SegmentedControl>
            <Button
              aria-label={formatMessage(copyPt.renewalRemove, labelOf(id, criteria))}
              disabled={busy}
              onClick={() => set(id, "off")}
              size="icon-sm"
              variant="ghost"
            >
              <X aria-hidden="true" />
            </Button>
          </li>
        ))}
        {free.length > 0 && (
          <li>
            <Select
              items={free.map((id) => ({ value: id, label: labelOf(id, criteria) }))}
              onValueChange={(id: Id | null) => id && set(id, "warn")}
              value={null}
            >
              <SelectTrigger aria-label={copyPt.renewalNewCriterion} disabled={busy} size="sm">
                <Plus aria-hidden="true" className="size-4 text-icon" />
                <SelectValue placeholder={copyPt.renewalNewCriterion} />
              </SelectTrigger>
              <SelectContent>
                {free.map((id) => (
                  <SelectItem key={id} value={id}>
                    {labelOf(id, criteria)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </li>
        )}
      </ul>
      <Minimum
        key={settings.minimum}
        busy={busy}
        save={(minimum) => save({ minimum })}
        settings={settings}
      />
    </SheetBody>
  );
}

/** The automatic signals: each one only warns, or also holds the person out of the bulk action. */
export function SettingsButton({
  board,
  semesterId,
}: {
  board: Board | undefined;
  semesterId: string;
}): ReactElement {
  return (
    <Sheet>
      <SheetTrigger
        render={
          <Button
            aria-label={copyPt.renewalCriteria}
            disabled={board === undefined}
            size="icon-sm"
            title={copyPt.renewalCriteria}
            variant="ghost"
          />
        }
      >
        <Settings2 aria-hidden="true" />
      </SheetTrigger>
      <SheetPortal>
        <SheetBackdrop />
        <SheetContent>
          <SheetHeader>
            <SheetTitle>{copyPt.renewalCriteria}</SheetTitle>
          </SheetHeader>
          {board && <CriteriaList semesterId={semesterId} settings={board.settings} />}
        </SheetContent>
      </SheetPortal>
    </Sheet>
  );
}
