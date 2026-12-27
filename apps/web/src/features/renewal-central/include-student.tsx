"use client";

import { useEffect, useState, type ReactElement } from "react";

import Link from "next/link";

import {
  Button,
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverTitle,
  PopoverTrigger,
} from "@lazuli/ui";

import copyPt from "../../i18n/pt";
import { FindStudent } from "~/features/class-formation/find-student-dialog";
import { PlacementForm, PlacementLoading } from "~/features/class-formation/placement-form";
import { trpc } from "~/lib/trpc";
import { say, useFailure } from "./commands";
import type { OrganizationBoard } from "./formation";
import { counted } from "./model";

/** Who is in the school and not in this semester: who, then which stage and class. */
export function IncludeStudent({ formation }: { formation: OrganizationBoard }): ReactElement {
  const [step, setStep] = useState<"closed" | "find" | { studentId: string }>("closed");
  const close = (): void => setStep("closed");
  return (
    <>
      <Button className="lz-arrive" onClick={() => setStep("find")} size="sm" variant="secondary">
        {copyPt.renewalIncludeStudent}
      </Button>
      {step === "find" && (
        <FindStudent
          board={formation}
          onChoose={(studentId) => setStep({ studentId })}
          onClose={close}
        />
      )}
      {typeof step === "object" && (
        <PlacementForm
          board={formation}
          onClose={close}
          onFeedback={say}
          studentId={step.studentId}
        />
      )}
    </>
  );
}

/** The same form for someone already found, from a page that may not have the classes loaded yet. */
export function IncludeInSemester({
  studentId,
  semesterId,
  originEnrollmentId,
  onClose,
}: {
  studentId: string;
  semesterId: string;
  originEnrollmentId?: string;
  onClose: () => void;
}): ReactElement | null {
  const { data, error } = trpc.semesterOrganization.detail.useQuery({ semesterId });
  const failure = useFailure();
  const failed = error !== null && data === undefined;
  useEffect(() => {
    if (!failed) return;
    failure({ message: error?.message ?? "", title: copyPt.renewalNotLoaded });
    onClose();
  }, [error, failed, failure, onClose]);
  if (!data) return failed ? null : <PlacementLoading onClose={onClose} pending />;
  return (
    <PlacementForm
      board={data}
      onClose={onClose}
      onFeedback={say}
      studentId={studentId}
      {...(originEnrollmentId === undefined ? {} : { originEnrollmentId })}
    />
  );
}

/** They enrolled before the school had a semester to put them in. The record is where it is set. */
export function UndatedIntakes(): ReactElement | null {
  const { data } = trpc.semesterOrganization.undatedIntakes.useQuery();
  if (!data || data.length === 0) return null;
  return (
    <Popover>
      <PopoverTrigger render={<Button className="lz-arrive w-fit" size="inline" variant="link" />}>
        {counted(data.length, [copyPt.renewalOneUndated, copyPt.renewalManyUndated])}
      </PopoverTrigger>
      <PopoverContent align="start" className="grid grid-cols-[minmax(0,1fr)] gap-2" size="lg">
        <PopoverTitle>{copyPt.renewalUndated}</PopoverTitle>
        <PopoverDescription>{copyPt.renewalUndatedNote}</PopoverDescription>
        <ul className="scrollbar-subtle grid max-h-96 content-start divide-y divide-border-subtle overflow-y-auto">
          {data.map(({ studentId, student, stage }) => (
            <li key={studentId} className="flex items-baseline justify-between gap-3 py-1.5">
              <Button
                className="min-h-0 min-w-0 text-foreground"
                nativeButton={false}
                render={<Link href={`/alunos/${studentId}`} />}
                size="inline"
                variant="link"
              >
                <span className="truncate font-normal" translate="no">
                  {student.fullName}
                </span>
              </Button>
              <span className="shrink-0 text-caption text-muted-foreground">
                {stage?.internalCode ?? copyPt.stageTbd}
              </span>
            </li>
          ))}
        </ul>
      </PopoverContent>
    </Popover>
  );
}
