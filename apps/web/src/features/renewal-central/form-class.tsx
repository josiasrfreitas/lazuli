"use client";

import { useState, type ReactElement } from "react";

import { useRouter } from "next/navigation";

import {
  Button,
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
  toastManager,
  type ButtonProps,
} from "@lazuli/ui";

import copyPt from "../../i18n/pt";
import { stageLabel } from "~/features/class-formation/model";
import { ClassPlanForm } from "~/features/class-formation/plan-form";
import { queueOf, type OrganizationBoard, type PendingGroup } from "./formation";
import { roomHref, type Place } from "./location";
import { counted } from "./model";

const amountsOf = ({ rows, leads }: PendingGroup): string =>
  [
    rows.length > 0 && counted(rows.length, [copyPt.renewalWaitingOne, copyPt.renewalWaitingMany]),
    leads.length > 0 && counted(leads.length, [copyPt.renewalOneLead, copyPt.renewalManyLeads]),
  ]
    .filter(Boolean)
    .join(", ");

/** The same form of the class setup, which leads to the room it made. */
function NewRoom({
  group,
  place,
  semesterId,
  onClose,
}: {
  group?: PendingGroup | undefined;
  place: Place;
  semesterId: string;
  onClose: () => void;
}): ReactElement {
  const router = useRouter();
  return (
    <ClassPlanForm
      group={group}
      onClose={onClose}
      onSaved={(id) => {
        toastManager.add({ title: copyPt.renewalRoomFormed, type: "job-success" });
        onClose();
        router.push(roomHref(id, place));
      }}
      semesterId={semesterId}
    />
  );
}

type FormProps = {
  formation: OrganizationBoard;
  place: Place;
  /** Only this stage, such as the one of the room on screen. */
  stageId?: string | null;
  variant?: ButtonProps["variant"];
};

/** With more than one stage waiting, which of them is the question before the form. */
export function FormClass({
  formation,
  place,
  stageId,
  variant = "secondary",
}: FormProps): ReactElement | null {
  const [group, setGroup] = useState<PendingGroup | null>(null);
  const [open, setOpen] = useState(false);
  const groups = queueOf(formation).filter((item) => !stageId || item.stageId === stageId);
  const [only] = groups;
  if (!only && !group) return null;
  const button = <Button className="lz-arrive" size="sm" variant={variant} />;
  return (
    <>
      {groups.length === 1 && only ? (
        <Button className="lz-arrive" onClick={() => setGroup(only)} size="sm" variant={variant}>
          {copyPt.renewalFormClass}
        </Button>
      ) : (
        <Popover onOpenChange={setOpen} open={open}>
          <PopoverTrigger render={button}>{copyPt.renewalFormClass}</PopoverTrigger>
          <PopoverContent align="start" size="menu">
            <PopoverTitle className="px-2 py-1.5 text-caption font-normal text-muted-foreground">
              {copyPt.renewalFormWhichStage}
            </PopoverTitle>
            <ul className="scrollbar-subtle grid max-h-80 min-w-64 overflow-y-auto">
              {groups.map((item) => (
                <li key={item.stageId} className="grid">
                  <Button
                    className="gap-6 *:w-full"
                    onClick={() => {
                      setOpen(false);
                      setGroup(item);
                    }}
                    size="sm"
                    variant="ghost"
                  >
                    {stageLabel(item.stageCode)}
                    <span className="ml-auto font-normal tabular-nums text-muted-foreground">
                      {amountsOf(item)}
                    </span>
                  </Button>
                </li>
              ))}
            </ul>
          </PopoverContent>
        </Popover>
      )}
      {group && (
        <NewRoom
          group={group}
          onClose={() => setGroup(null)}
          place={place}
          semesterId={formation.semester.id}
        />
      )}
    </>
  );
}

/** A class with nobody in it yet. */
export function NewClass({
  place,
  semesterId,
  variant = "secondary",
}: {
  place: Place;
  semesterId: string;
  variant?: ButtonProps["variant"];
}): ReactElement {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)} size="sm" variant={variant}>
        {copyPt.newClass}
      </Button>
      {open && <NewRoom onClose={() => setOpen(false)} place={place} semesterId={semesterId} />}
    </>
  );
}
