"use client";

import { useState, type ReactElement } from "react";

import { Check, ChevronDown } from "lucide-react";

import { Button, Popover, PopoverContent, PopoverTrigger } from "@lazuli/ui";

import copyPt from "../../i18n/pt";
import { dateOnly } from "~/features/class-formation/shared";
import { toDateOnlySaoPaulo } from "~/lib/format";
import { trpc } from "~/lib/trpc";
import { useLocation } from "./location";

type Period = { id: string; name: string; startDate: Date; endDate: Date };
type Choice = { id: string; name: string; note: string };

/** The semester under way and the next one, and the one on screen when it is neither. */
export function choicesOf(
  periods: readonly Period[],
  { today, shown }: { today: string; shown: string },
): Choice[] {
  const inOrder = periods.toSorted(
    (one, other) => one.startDate.getTime() - other.startDate.getTime(),
  );
  const current = inOrder.find(
    (period) => dateOnly(period.startDate) <= today && dateOnly(period.endDate) >= today,
  );
  const next = inOrder.find((period) => dateOnly(period.startDate) > today);
  const note = ({ id }: Period): string => {
    if (id === current?.id) return copyPt.renewalCurrentSemester;
    return id === next?.id ? copyPt.renewalNextSemester : "";
  };
  return inOrder
    .filter(({ id }) => id === current?.id || id === next?.id || id === shown)
    .map((period) => ({ id: period.id, name: period.name, note: note(period) }));
}

export function SemesterSwitch({ semesterId }: { semesterId: string }): ReactElement | null {
  const { setSemester } = useLocation();
  const [open, setOpen] = useState(false);
  const { data = [] } = trpc.semesterOrganization.semesters.useQuery();
  const choices = choicesOf(data, { today: toDateOnlySaoPaulo(new Date()), shown: semesterId });
  if (choices.length < 2) return null;
  return (
    <Popover onOpenChange={setOpen} open={open}>
      <PopoverTrigger
        aria-label={copyPt.renewalSwitchSemester}
        render={
          <Button
            className="lz-arrive"
            size="icon-sm"
            title={copyPt.renewalSwitchSemester}
            variant="ghost"
          />
        }
      >
        <ChevronDown aria-hidden="true" />
      </PopoverTrigger>
      <PopoverContent align="start" size="menu">
        <ul className="grid min-w-44">
          {choices.map(({ id, name, note }) => (
            <li key={id} className="grid">
              <Button
                aria-current={id === semesterId || undefined}
                className="justify-start"
                onClick={() => {
                  setOpen(false);
                  setSemester(id);
                }}
                size="sm"
                variant="ghost"
              >
                <span className="grid size-4 place-items-center">
                  {id === semesterId && <Check aria-hidden="true" />}
                </span>
                <span className="tabular-nums">{name}</span>
                <span className="ml-auto font-normal text-muted-foreground">{note}</span>
              </Button>
            </li>
          ))}
        </ul>
      </PopoverContent>
    </Popover>
  );
}
