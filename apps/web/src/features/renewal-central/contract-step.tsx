"use client";

import { useState, type ReactElement } from "react";

import { Button } from "@lazuli/ui";

import copyPt from "../../i18n/pt";
import { useIntakeAvailable } from "~/features/students/new-student/intake-access";
import { NewStudentDialog } from "~/features/students/new-student/new-student-dialog";
import { trpc } from "~/lib/trpc";
import type { Person } from "./model";

/** Who comes in without a contract gets one in the same assistant as any new student. */
export function ContractStep({ person }: { person: Person }): ReactElement | null {
  const [open, setOpen] = useState(false);
  const missing =
    useIntakeAvailable() && person.entry !== null && person.finance === null && !person.exit;
  const pending = trpc.students.pendingActions.useQuery(
    { id: person.studentId },
    { enabled: missing },
  );
  const offered = missing && pending.data?.items.some((item) => item.type === "CONTRACT");
  if (!offered) return null;
  return (
    <>
      <Button className="lz-arrive" onClick={() => setOpen(true)} size="sm" variant="secondary">
        {copyPt.renewalRegisterContract}
      </Button>
      <NewStudentDialog
        existingStudentId={person.studentId}
        initialStep="contract"
        onCreated={() => setOpen(false)}
        onOpenChange={setOpen}
        open={open}
      />
    </>
  );
}
