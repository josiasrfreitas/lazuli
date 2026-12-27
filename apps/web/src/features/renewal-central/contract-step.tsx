"use client";

import { useState, type ReactElement } from "react";
import dynamic from "next/dynamic";

import { Button } from "@lazuli/ui";

import copyPt from "../../i18n/pt";
import { useStaffAccess } from "~/lib/staff-access-context";
import type { Person } from "./model";

const ContinuityDialog = dynamic(() =>
  import("~/features/continuity/continuity-dialog").then((module) => module.ContinuityDialog),
);

/** The class, the books and the contract of this person, in the conversation the record opens. */
export function ContractStep({ person }: { person: Person }): ReactElement | null {
  const [open, setOpen] = useState(false);
  const contracts = useStaffAccess().can("contracts-receivables");
  const settled = person.exit !== null || person.finishing === "done";
  if (!contracts || settled || (person.entry && person.finance)) return null;
  return (
    <>
      <Button className="lz-arrive" onClick={() => setOpen(true)} size="sm" variant="secondary">
        {person.entry ? copyPt.renewalRegisterContract : copyPt.reEnroll}
      </Button>
      {open && <ContinuityDialog studentId={person.studentId} onClose={() => setOpen(false)} />}
    </>
  );
}
