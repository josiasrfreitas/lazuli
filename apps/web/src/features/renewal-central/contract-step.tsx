"use client";

import type { ReactElement } from "react";

import { ContinuityAction } from "~/features/continuity/continuity-action";
import { useStaffAccess } from "~/lib/staff-access-context";
import { personHref, useLocation } from "./location";
import type { Person } from "./model";

/**
 * What the record itself does next, from the formation. The contract sits beside the period that
 * lacks it; the class beside the room. Confirming only accepts the proposal: going to the class on
 * a day, repeating the stage or selling the book with it is done in this conversation.
 */
export function PersonStep({
  person,
  part,
}: {
  person: Person;
  part: "contract" | "class";
}): ReactElement | null {
  const contracts = useStaffAccess().can("contracts-receivables");
  const { semester, filter, view, list } = useLocation();
  const settled = person.exit !== null || person.finishing === "done";
  if (!contracts || settled || (person.entry && person.finance)) return null;
  const back = personHref(person.id, { semester, filter, view, list: list ?? undefined });
  return <ContinuityAction back={back} part={part} studentId={person.studentId} />;
}
