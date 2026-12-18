"use client";

import { useState, type ReactElement } from "react";

import {
  Button,
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
  toastManager,
} from "@lazuli/ui";

import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import { IntentLink } from "~/components/intent-link";
import { PlacementDateDialog } from "~/features/class-formation/placement-date-dialog";
import { useOrganizationRefresh } from "~/features/class-formation/shared";
import { trpc } from "~/lib/trpc";
import { failureOf, offerUndo, useFailure } from "./commands";
import {
  entryOf,
  mayWithdraw,
  type ClassPlan,
  type Obstacle,
  type OrganizationBoard,
  type Placement,
  type Publication,
} from "./formation";
import { personHref, type Place } from "./location";
import { counted, fullDate } from "./model";

type Publish = { run: (rows: readonly Placement[]) => Promise<boolean>; busy: boolean };

/**
 * Publishes and, while nobody entered, offers the way back. The entries are read again before the
 * offer: only the server knows which of them are scheduled and with which version.
 */
function usePublish(plan: ClassPlan, today: string): Publish {
  const utils = trpc.useUtils();
  const refresh = useOrganizationRefresh();
  const failure = useFailure();
  const publish = trpc.semesterOrganization.publish.useMutation();
  const withdraw = trpc.semesterOrganization.withdraw.useMutation();
  const [busy, setBusy] = useState(false);

  async function undo(rows: readonly Placement[]): Promise<void> {
    try {
      for (const { id, version } of rows)
        await withdraw.mutateAsync({ id, version, reason: copyPt.renewalPublishUndoReason });
      toastManager.add({ title: copyPt.renewalPublicationUndone, type: "job-success" });
    } catch (error) {
      failure(failureOf(error instanceof Error ? error : null));
    } finally {
      await refresh();
    }
  }

  async function announce(rows: readonly Placement[], semesterId: string): Promise<void> {
    const done = counted(rows.length, [copyPt.renewalPublishedOne, copyPt.renewalPublishedMany]);
    const ids = new Set(rows.map((row) => row.id));
    const formation = await utils.semesterOrganization.detail.fetch({ semesterId });
    const published = formation.placements.filter((row) => ids.has(row.id));
    if (published.every((row) => mayWithdraw(row, { formation, today })))
      offerUndo(done, () => void undo(published));
    else toastManager.add({ title: done, type: "job-success" });
  }

  async function run(rows: readonly Placement[]): Promise<boolean> {
    const [first] = rows;
    if (!first || busy) return false;
    setBusy(true);
    try {
      await publish.mutateAsync({
        planId: plan.id,
        version: plan.version,
        placements: rows.map(({ id, version }) => ({ id, version })),
      });
      await refresh();
      await announce(rows, first.semesterId);
      return true;
    } catch (error) {
      failure(failureOf(error instanceof Error ? error : null));
      return false;
    } finally {
      setBusy(false);
    }
  }
  return { run, busy };
}

function entryText(rows: readonly Placement[], formation: OrganizationBoard): string {
  const dates = rows.map((row) => entryOf(row, formation)).toSorted();
  const first = fullDate(dates[0] ?? "");
  const last = fullDate(dates.at(-1) ?? "");
  if (first !== last) return formatMessage(copyPt.renewalPublishEnterFrom, first, last);
  return formatMessage(
    rows.length === 1 ? copyPt.renewalPublishEnters : copyPt.renewalPublishEnterMany,
    first,
  );
}

/** Publishing enrolls people, so who, when and who stays out come before the last click. */
export function PublishRoom({
  plan,
  publication: { ready, held },
  formation,
  today,
}: {
  plan: ClassPlan;
  publication: Publication;
  formation: OrganizationBoard;
  today: string;
}): ReactElement | null {
  const [open, setOpen] = useState(false);
  const { run, busy } = usePublish(plan, today);
  if (ready.length === 0) return null;
  const amount = counted(ready.length, [copyPt.renewalPublishOne, copyPt.renewalPublishMany]);
  return (
    <Popover onOpenChange={setOpen} open={open}>
      <PopoverTrigger render={<Button className="lz-arrive tabular-nums" size="sm" />}>
        {plan.classId ? amount : copyPt.renewalPublishRoom}
      </PopoverTrigger>
      <PopoverContent align="end" className="grid gap-3">
        <div className="grid gap-1">
          <PopoverTitle>{amount}</PopoverTitle>
          <p className="text-control text-muted-foreground">{entryText(ready, formation)}</p>
          {held > 0 && (
            <p className="text-control text-muted-foreground">
              {counted(held, [copyPt.renewalPublishLeftOne, copyPt.renewalPublishLeftMany])}
            </p>
          )}
        </div>
        <Button
          className="justify-self-end"
          disabled={busy}
          onClick={() => void run(ready).then((done) => done && setOpen(false))}
          size="sm"
        >
          {busy ? copyPt.sending : copyPt.renewalPublishConfirm}
        </Button>
      </PopoverContent>
    </Popover>
  );
}

function ObstacleItem({
  obstacle: { reason, rows, late },
  place,
  changeDate,
}: {
  obstacle: Obstacle;
  place: Place;
  changeDate: (row: Placement) => void;
}): ReactElement {
  return (
    <li className="lz-arrive grid gap-1">
      <p className="flex items-baseline justify-between gap-2 text-control font-semibold">
        {reason}
        <span className="font-normal tabular-nums text-muted-foreground">{rows.length}</span>
      </p>
      <ul className="grid gap-0.5">
        {rows.map((row) => (
          <li key={row.id} className="flex items-center justify-between gap-2">
            <Button
              className="min-h-0 min-w-0 text-foreground"
              nativeButton={false}
              render={<IntentLink href={personHref(row.id, { ...place, list: "turma" })} />}
              size="inline"
              variant="link"
            >
              <span className="truncate" translate="no">
                {row.studentName}
              </span>
            </Button>
            {late && (
              <Button
                aria-label={formatMessage(copyPt.renewalChangeDateOf, row.studentName)}
                className="shrink-0"
                onClick={() => changeDate(row)}
                size="inline"
                variant="link"
              >
                {copyPt.renewalChangeDate}
              </Button>
            )}
          </li>
        ))}
      </ul>
    </li>
  );
}

/** What holds the publication, reason by reason, with the way to each person. */
export function PublishObstacles({
  publication: { obstacles },
  formation,
  place,
}: {
  publication: Publication;
  formation: OrganizationBoard;
  place: Place;
}): ReactElement | null {
  const [dating, setDating] = useState<Placement | null>(null);
  if (obstacles.length === 0 && !dating) return null;
  return (
    <section className="lz-arrive grid content-start gap-3 rounded-lg bg-card p-4">
      <h2 className="text-h3 font-semibold">{copyPt.renewalMissingToPublish}</h2>
      <ul className="scrollbar-subtle grid max-h-60 content-start gap-3 overflow-y-auto">
        {obstacles.map((obstacle) => (
          <ObstacleItem
            key={obstacle.reason}
            changeDate={setDating}
            obstacle={obstacle}
            place={place}
          />
        ))}
      </ul>
      {dating && (
        <PlacementDateDialog
          board={formation}
          onClose={() => setDating(null)}
          onFeedback={() =>
            toastManager.add({ title: copyPt.renewalDateChanged, type: "job-success" })
          }
          row={dating}
        />
      )}
    </section>
  );
}
