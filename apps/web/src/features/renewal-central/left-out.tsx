"use client";

import { createContext, use, useMemo, useState, type ReactElement, type ReactNode } from "react";

import Link from "next/link";

import {
  Button,
  Dialog,
  DialogBackdrop,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogPortal,
  DialogTitle,
} from "@lazuli/ui";

import type { RouterOutputs } from "@lazuli/api";
import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import { trpc } from "~/lib/trpc";
import { IncludeInSemester } from "./include-student";
import { counted } from "./model";

export type LeftOut = RouterOutputs["semesterOrganization"]["leftOut"][number];

export const leftOutTitle = (amount: number): string =>
  counted(amount, [copyPt.renewalLeftOutOne, copyPt.renewalLeftOutMany]);

/** Who stayed out and why, each one with the way in. */
export function LeftOutList({
  people,
  onInclude,
}: {
  people: readonly LeftOut[];
  onInclude: (person: LeftOut) => void;
}): ReactElement {
  return (
    <ul className="grid divide-y divide-border-subtle">
      {people.map((person) => (
        <li key={person.studentId} className="flex items-center justify-between gap-3 py-2">
          <span className="grid min-w-0">
            <Button
              className="min-h-0 min-w-0 justify-start text-foreground"
              nativeButton={false}
              render={<Link href={`/alunos/${person.studentId}`} />}
              size="inline"
              variant="link"
            >
              <span className="truncate font-normal" translate="no">
                {person.name}
              </span>
            </Button>
            <span className="text-caption text-muted-foreground">
              {person.reason} · {person.className}
            </span>
          </span>
          <Button
            aria-label={formatMessage(copyPt.renewalIncludeName, person.name)}
            className="shrink-0"
            onClick={() => onInclude(person)}
            size="sm"
            variant="secondary"
          >
            {copyPt.include}
          </Button>
        </li>
      ))}
    </ul>
  );
}

type Shown = { people: readonly LeftOut[]; show: () => void };
const Context = createContext<Shown>({ people: [], show: () => {} });
export const useLeftOut = (): Shown => use(Context);

/** Holds the list for the whole page: preparing replaces the card its button is in. */
export function LeftOutHost({
  semesterId,
  children,
}: {
  semesterId: string;
  children: ReactNode;
}): ReactElement {
  const [open, setOpen] = useState(false);
  const [including, setIncluding] = useState<LeftOut | null>(null);
  const { data } = trpc.semesterOrganization.leftOut.useQuery(
    { semesterId },
    { enabled: semesterId !== "" },
  );
  const shown = useMemo<Shown>(() => ({ people: data ?? [], show: () => setOpen(true) }), [data]);
  const { people } = shown;
  return (
    <Context value={shown}>
      {children}
      <Dialog onOpenChange={setOpen} open={open && people.length > 0}>
        <DialogPortal>
          <DialogBackdrop />
          <DialogContent className="max-h-[min(40rem,calc(100dvh-2rem))]">
            <DialogHeader>
              <DialogTitle>{leftOutTitle(people.length)}</DialogTitle>
              <DialogDescription>{copyPt.renewalLeftOutNote}</DialogDescription>
            </DialogHeader>
            <DialogBody className="mt-4">
              <LeftOutList
                onInclude={(person) => {
                  setOpen(false);
                  setIncluding(person);
                }}
                people={people}
              />
            </DialogBody>
          </DialogContent>
        </DialogPortal>
      </Dialog>
      {including && (
        <IncludeInSemester
          onClose={() => setIncluding(null)}
          semesterId={semesterId}
          originEnrollmentId={including.enrollmentId}
          studentId={including.studentId}
        />
      )}
    </Context>
  );
}
