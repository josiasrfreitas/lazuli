"use client";

import { useState, type ReactElement } from "react";

import { Archive } from "lucide-react";
import Link from "next/link";

import {
  Button,
  EmptyState,
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
  toastManager,
} from "@lazuli/ui";

import copyPt from "../../i18n/pt";
import { stageLabel } from "~/features/class-formation/model";
import { PlanStatusDialog } from "~/features/class-formation/plan-status-dialog";
import { compactSchedule } from "~/features/class-formation/shared";
import { pptTeacherLabel } from "~/lib/format";
import { Blank } from "./empty";
import type { ClassPlan, OrganizationBoard } from "./formation";
import { centralHref, roomHref, type Place } from "./location";
import { counted } from "./model";

const closedOf = ({ plans }: OrganizationBoard): ClassPlan[] =>
  plans.filter((plan) => !plan.active);

const planTitle = ({ scheduleType, stageCode, teacherName }: ClassPlan): string =>
  scheduleType === "PERSONALIZED" ? pptTeacherLabel(teacherName) : stageLabel(stageCode);
const planText = (plan: ClassPlan): string =>
  [planTitle(plan), plan.slots.length > 0 ? compactSchedule(plan.slots) : copyPt.timetableToSet]
    .filter(Boolean)
    .join(", ");

/** A closed class keeps its address, and from there it can open again. */
export function ClosedRoom({ plan, place }: { plan: ClassPlan; place: Place }): ReactElement {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Blank>
        <EmptyState
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <Button onClick={() => setOpen(true)} size="sm">
                {copyPt.reopenClass}
              </Button>
              <Button
                nativeButton={false}
                render={<Link href={centralHref(place)} />}
                size="sm"
                variant="secondary"
              >
                {copyPt.viewAllClasses}
              </Button>
            </div>
          }
          description={`${planText(plan)}. ${copyPt.renewalReopenNote}`}
          icon={<Archive />}
          title={copyPt.renewalClosed}
        />
      </Blank>
      {open && (
        <PlanStatusDialog
          onClose={() => setOpen(false)}
          onFeedback={() => toastManager.add({ title: copyPt.renewalOpened, type: "job-success" })}
          open
          plan={plan}
        />
      )}
    </>
  );
}

/** They left the list, not the semester: a quiet line at its end leads to each. */
export function ClosedRooms({
  formation,
  place,
}: {
  formation: OrganizationBoard;
  place: Place;
}): ReactElement | null {
  const closed = closedOf(formation);
  if (closed.length === 0) return null;
  return (
    <p className="lz-arrive pt-4">
      <Popover>
        <PopoverTrigger render={<Button size="inline" variant="link" />}>
          {counted(closed.length, [copyPt.renewalOneClosed, copyPt.renewalManyClosed])}
        </PopoverTrigger>
        <PopoverContent align="start" className="grid gap-2" side="top" size="lg">
          <PopoverTitle>{copyPt.renewalReopen}</PopoverTitle>
          <ul className="scrollbar-subtle grid max-h-80 overflow-y-auto">
            {closed.map((plan) => (
              <li key={plan.id} className="grid">
                <Button
                  className="justify-start"
                  nativeButton={false}
                  render={<Link href={roomHref(plan.id, place)} />}
                  size="sm"
                  variant="ghost"
                >
                  <span className="truncate">{planText(plan)}</span>
                </Button>
              </li>
            ))}
          </ul>
        </PopoverContent>
      </Popover>
    </p>
  );
}
