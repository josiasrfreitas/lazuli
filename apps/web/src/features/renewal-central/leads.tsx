"use client";

import { useEffect, useState, type ReactElement } from "react";

import Link from "next/link";
import { useRouter } from "next/navigation";

import {
  Button,
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverTitle,
  PopoverTrigger,
  toastManager,
} from "@lazuli/ui";

import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import { stageLabel } from "~/features/class-formation/model";
import { compactSchedule, useOrganizationRefresh } from "~/features/class-formation/shared";
import { formatScheduleType } from "~/features/classes/labels";
import { trpc } from "~/lib/trpc";
import { useFailure } from "./commands";
import { servesLead, type ClassPlan, type Lead, type OrganizationBoard } from "./formation";
import { roomHref, useLocation, type Place } from "./location";
import { counted } from "./model";

/** In a room the stage is already the one on screen. */
const about = ({ stage, scheduleType, format }: Lead, inRoom: boolean): string =>
  [
    inRoom ? "" : stageLabel(stage?.internalCode),
    scheduleType ? formatScheduleType(scheduleType) : "",
    format === "ONLINE" ? copyPt.online : "",
  ]
    .filter(Boolean)
    .join(", ");

const planText = (plan: ClassPlan): string =>
  plan.slots.length > 0 ? compactSchedule(plan.slots) : plan.name;

function useReserve(): { reserve: (lead: Lead, plan: ClassPlan) => void; busy: boolean } {
  const refresh = useOrganizationRefresh();
  const failure = useFailure();
  const mutation = trpc.semesterOrganization.assignLeadInterest.useMutation({ onError: failure });
  return {
    busy: mutation.isPending,
    reserve: (lead, plan) =>
      mutation.mutate(
        { leadId: lead.id, planId: plan.id },
        {
          onSuccess: () => {
            void refresh();
            toastManager.add({
              title: formatMessage(copyPt.renewalReservedIn, lead.fullName),
              type: "job-success",
            });
          },
        },
      ),
  };
}

/** Where the seat could be, one click each. */
function Options({ lead, plans }: { lead: Lead; plans: readonly ClassPlan[] }): ReactElement {
  const { reserve, busy } = useReserve();
  if (plans.length === 0)
    return (
      <p className="lz-arrive text-caption text-muted-foreground">{copyPt.renewalNoRoomForLead}</p>
    );
  return (
    <ul className="lz-arrive grid">
      {plans.map((plan) => (
        <li key={plan.id} className="flex h-9 items-center gap-2">
          <span className="grid min-w-0 flex-1">
            <span className="truncate text-caption">{planText(plan)}</span>
          </span>
          <Button
            aria-label={`${formatMessage(copyPt.renewalReserveFor, lead.fullName)}: ${planText(plan)}`}
            disabled={busy}
            onClick={() => reserve(lead, plan)}
            size="sm"
            variant="secondary"
          >
            {copyPt.renewalReserve}
          </Button>
        </li>
      ))}
    </ul>
  );
}

/**
 * Someone interested who is not a student yet. `room` is the class on screen: there the seat is
 * one click; elsewhere the classes that serve open below the name.
 */
export function LeadRow({
  lead,
  formation,
  room,
  chosen = false,
}: {
  lead: Lead;
  formation: OrganizationBoard;
  room?: ClassPlan | undefined;
  /** Another page sent here for this one: its classes are open already. */
  chosen?: boolean;
}): ReactElement {
  const [choosing, setChoosing] = useState(chosen);
  const { reserve, busy } = useReserve();
  const reserved = lead.allocationPlanId !== null;
  return (
    <li className="lz-arrive grid grid-cols-[minmax(0,1fr)] gap-1 py-1.5">
      <div className="flex items-center gap-3">
        <div className="grid min-w-0 flex-1 justify-items-start">
          <span className="max-w-full truncate text-control" title={lead.fullName} translate="no">
            {lead.fullName}
          </span>
          <span className="flex max-w-full items-baseline gap-3 text-caption text-muted-foreground">
            <span className="truncate">{about(lead, room !== undefined)}</span>
            <Button
              aria-label={formatMessage(copyPt.renewalFinishEnrollmentOf, lead.fullName)}
              className="min-h-0 shrink-0"
              nativeButton={false}
              render={<Link href={`/interessados/${lead.id}`} />}
              size="inline"
              variant="link"
            >
              {copyPt.renewalFinishEnrollment}
            </Button>
          </span>
        </div>
        {!reserved && (
          <Button
            aria-expanded={room ? undefined : choosing}
            aria-label={formatMessage(copyPt.renewalReserveFor, lead.fullName)}
            disabled={busy}
            onClick={() => (room ? reserve(lead, room) : setChoosing(!choosing))}
            size="sm"
            variant="secondary"
          >
            {copyPt.renewalReserve}
          </Button>
        )}
      </div>
      {choosing && !reserved && (
        <Options lead={lead} plans={formation.plans.filter((plan) => servesLead(lead, plan))} />
      )}
    </li>
  );
}

/**
 * A quiet line beside who has no class: leads wait too, but never enter the count. Sent here for
 * one of them, it opens with them first, or goes to the class where they have a seat.
 */
export function WaitingLeads({
  formation,
  place,
}: {
  formation: OrganizationBoard;
  place: Place;
}): ReactElement | null {
  const { lead: sent } = useLocation();
  const router = useRouter();
  const reserved = formation.waitingLeads.find((lead) => lead.id === sent)?.allocationPlanId;
  useEffect(() => {
    if (reserved) router.replace(roomHref(reserved, place));
  }, [place, reserved, router]);
  const leads = formation.waitingLeads.filter((lead) => !lead.allocationPlanId);
  if (leads.length === 0) return null;
  return (
    <Popover defaultOpen={leads.some((lead) => lead.id === sent)}>
      <PopoverTrigger render={<Button className="lz-arrive w-fit" size="inline" variant="link" />}>
        {counted(leads.length, [copyPt.renewalOneLeadWaits, copyPt.renewalManyLeadsWait])}
      </PopoverTrigger>
      <PopoverContent align="start" className="grid grid-cols-[minmax(0,1fr)] gap-2" size="lg">
        <PopoverTitle>{copyPt.prospects}</PopoverTitle>
        <PopoverDescription>{copyPt.renewalLeadsNotCounted}</PopoverDescription>
        <ul className="scrollbar-subtle grid max-h-96 content-start divide-y divide-border-subtle overflow-y-auto">
          {leads
            .toSorted((one, other) => Number(other.id === sent) - Number(one.id === sent))
            .map((lead) => (
              <LeadRow key={lead.id} chosen={lead.id === sent} formation={formation} lead={lead} />
            ))}
        </ul>
      </PopoverContent>
    </Popover>
  );
}

/** The leads of one room: with a seat kept in it, or waiting for one. */
export function RoomLeads({
  room,
  formation,
}: {
  room: ClassPlan;
  formation: OrganizationBoard;
}): ReactElement | null {
  const kept = formation.waitingLeads.filter((lead) => lead.allocationPlanId === room.id);
  const waiting = formation.waitingLeads.filter(
    (lead) => !lead.allocationPlanId && servesLead(lead, room),
  );
  const groups = [
    { title: copyPt.renewalReservedHere, leads: kept },
    { title: copyPt.prospects, leads: waiting },
  ].filter(({ leads }) => leads.length > 0);
  if (groups.length === 0) return null;
  return (
    <div className="lz-arrive grid grid-cols-[minmax(0,1fr)] gap-3 border-t border-border-subtle pt-3">
      {groups.map(({ title, leads }) => (
        <section key={title} className="grid grid-cols-[minmax(0,1fr)]">
          <h3 className="text-caption font-semibold text-muted-foreground">{title}</h3>
          <ul>
            {leads.map((lead) => (
              <LeadRow key={lead.id} formation={formation} lead={lead} room={room} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
