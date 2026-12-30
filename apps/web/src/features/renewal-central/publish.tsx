"use client";

import { useRef, useState, type ReactElement } from "react";

import { formationBlocker } from "@lazuli/domain";
import { Button, Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@lazuli/ui";
import { MAX_WITHDRAWN_PUBLICATION } from "@lazuli/validators";

import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import { IntentLink } from "~/components/intent-link";
import { PlacementDateDialog } from "~/features/class-formation/placement-date-dialog";
import { useOrganizationRefresh } from "~/features/class-formation/shared";
import { trpc } from "~/lib/trpc";
import { failureOf, offerUndo, say, useFailure } from "./commands";
import {
  entryOf,
  planText,
  type ClassPlan,
  type Obstacle,
  type OrganizationBoard,
  type Placement,
  type Publication,
} from "./formation";
import { personHref, type Place } from "./location";
import { counted, fullDate } from "./model";

export type Batch = { plan: ClassPlan; rows: readonly Placement[] };
type Publish = {
  /** Which classes were published, by id. Null when an earlier request is still going on. */
  run: (batches: readonly Batch[]) => Promise<readonly string[] | null>;
  busy: boolean;
};
type Entry = { id: string; version: number };

/** Already saved: a page that could not be read again must not look like a failure to save. */
function useReload(): () => Promise<void> {
  const refresh = useOrganizationRefresh();
  return () => refresh().catch(() => say(copyPt.renewalSavedNotReloaded));
}

type Refused = { plan: ClassPlan; error: Error | null };

/** One class alone tells its own reason; among several, which ones stayed out. */
function refusalOf(refused: readonly Refused[], asked: number): ReturnType<typeof failureOf> {
  const reason = failureOf(refused[0]?.error ?? null);
  if (asked === 1) return reason;
  return {
    title: counted(refused.length, [
      copyPt.renewalRoomNotPublished,
      copyPt.renewalRoomsNotPublished,
    ]),
    message: formatMessage(
      copyPt.renewalNotPublished,
      refused.map(({ plan }) => planText(plan)).join("; "),
      reason.message,
    ),
  };
}

/**
 * Publishes class by class, each one whole or not at all, and tells which stayed out. While nobody
 * entered, offers the way back for all of them, with the versions the server gave.
 */
function usePublish(formation: OrganizationBoard, today: string): Publish {
  const reload = useReload();
  const failure = useFailure();
  const publish = trpc.semesterOrganization.publish.useMutation();
  const withdraw = trpc.semesterOrganization.withdrawPublication.useMutation();
  const [busy, setBusy] = useState(false);
  // The second click of a double click comes before the button is drawn as disabled.
  const running = useRef(false);

  async function undo(placements: Entry[]): Promise<void> {
    try {
      await withdraw.mutateAsync({
        semesterId: formation.semester.id,
        placements,
        reason: copyPt.renewalPublishUndoReason,
      });
      say(copyPt.renewalPublicationUndone);
    } catch (error) {
      failure(failureOf(error instanceof Error ? error : null));
    }
    await reload();
  }

  function announce(rows: readonly Placement[], entries: Entry[]): void {
    const done = counted(rows.length, [copyPt.renewalPublishedOne, copyPt.renewalPublishedMany]);
    const reversible =
      entries.length === rows.length &&
      rows.length <= MAX_WITHDRAWN_PUBLICATION &&
      !entersToday(rows, { formation, today });
    if (reversible) offerUndo(done, () => void undo(entries));
    else say(done);
  }

  async function run(batches: readonly Batch[]): Promise<readonly string[] | null> {
    if (running.current) return null;
    running.current = true;
    setBusy(true);
    try {
      return await publishAll(batches);
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  async function publishAll(batches: readonly Batch[]): Promise<readonly string[]> {
    const published: Batch[] = [];
    const entries: Entry[] = [];
    const refused: Refused[] = [];
    for (const { plan, rows } of batches) {
      try {
        const { scheduled } = await publish.mutateAsync({
          planId: plan.id,
          version: plan.version,
          placements: rows.map(({ id, version }) => ({ id, version })),
        });
        published.push({ plan, rows });
        entries.push(...scheduled);
      } catch (error) {
        refused.push({ plan, error: error instanceof Error ? error : null });
      }
    }
    if (refused.length > 0) failure(refusalOf(refused, batches.length));
    // Last, so the way back stays in front of what was refused.
    if (published.length > 0) {
      announce(
        published.flatMap(({ rows }) => rows),
        entries,
      );
      await reload();
    }
    return published.map(({ plan }) => plan.id);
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

/** Who enters today is in class at once, so there is no way back to offer. */
export const entersToday = (
  rows: readonly Placement[],
  { formation, today }: { formation: OrganizationBoard; today: string },
): boolean => rows.some((row) => entryOf(row, formation) <= today);

function NoUndo(): ReactElement {
  return <p className="text-control text-warning">{copyPt.renewalPublishNoUndo}</p>;
}

const NAMED = 3;

function namedText(rows: readonly Placement[], words: [string, string]): string[] {
  if (rows.length === 0) return [];
  const names = rows.map((row) => row.studentName);
  const shown = names.slice(0, NAMED).join(", ");
  const rest = names.length - NAMED;
  const who = rest > 0 ? formatMessage(copyPt.renewalAndMore, shown, rest) : shown;
  return [`${counted(names.length, words)} ${who}.`];
}

const isBook = (warning: string): boolean => warning === formationBlocker.material;

/** Who enters with the contract or the book still to settle, each apart. It does not hold them. */
export function pendingTexts(rows: readonly Placement[]): string[] {
  return [
    ...namedText(
      rows.filter((row) => row.warnings.some((warning) => !isBook(warning))),
      [copyPt.renewalPublishPendingOne, copyPt.renewalPublishPendingMany],
    ),
    ...namedText(
      rows.filter((row) => row.warnings.some(isBook)),
      [copyPt.renewalPublishBookOne, copyPt.renewalPublishBookMany],
    ),
  ];
}

function PendingEntries({ rows }: { rows: readonly Placement[] }): ReactElement[] {
  return pendingTexts(rows).map((text) => (
    <p key={text} className="text-control text-warning">
      {text}
    </p>
  ));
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
  const { run, busy } = usePublish(formation, today);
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
          {entersToday(ready, { formation, today }) && <NoUndo />}
          <PendingEntries rows={ready} />
          {held > 0 && (
            <p className="text-control text-muted-foreground">
              {counted(held, [copyPt.renewalPublishLeftOne, copyPt.renewalPublishLeftMany])}
            </p>
          )}
        </div>
        <Button
          className="justify-self-end"
          disabled={busy}
          onClick={() =>
            void run([{ plan, rows: ready }]).then((done) => done?.length && setOpen(false))
          }
          size="sm"
        >
          {busy ? copyPt.sending : copyPt.renewalPublishConfirm}
        </Button>
      </PopoverContent>
    </Popover>
  );
}

export type PlanPublication = { plan: ClassPlan; publication: Publication };

/** One line for each class: who enters, who stays out and what holds them. */
function PublicationLine({
  plan,
  publication: { ready, held, obstacles },
}: PlanPublication): ReactElement {
  return (
    <li className="grid gap-0.5 py-1.5">
      <p className="flex items-baseline justify-between gap-3 text-control">
        <span className="truncate">{planText(plan)}</span>
        <span className="shrink-0 tabular-nums text-muted-foreground">
          {ready.length > 0
            ? counted(ready.length, [copyPt.value1Student, copyPt.formatStudents])
            : copyPt.renewalNobodyReady}
        </span>
      </p>
      {(held > 0 || ready.length === 0) && obstacles.length > 0 && (
        <p className="text-caption text-muted-foreground">
          {held > 0 && (
            <>{counted(held, [copyPt.renewalPublishLeftOne, copyPt.renewalPublishLeftMany])} </>
          )}
          {obstacles.map(({ reason }) => reason).join("; ")}
        </p>
      )}
    </li>
  );
}

/** The ticked classes together, with what each one leaves out before the last click. */
export function PublishRooms({
  plans,
  formation,
  today,
  onPublished,
}: {
  plans: readonly PlanPublication[];
  formation: OrganizationBoard;
  today: string;
  onPublished: (planIds: readonly string[]) => void;
}): ReactElement | null {
  const [open, setOpen] = useState(false);
  const { run, busy } = usePublish(formation, today);
  const batches = plans
    .filter(({ publication }) => publication.ready.length > 0)
    .map(({ plan, publication }) => ({ plan, rows: publication.ready }));
  const rows = batches.flatMap((batch) => batch.rows);
  if (rows.length === 0) return null;
  const amount = counted(rows.length, [copyPt.renewalPublishOne, copyPt.renewalPublishMany]);
  // Who enters comes first; the classes with nobody ready close the list.
  const ordered = plans.toSorted(
    (one, other) =>
      Number(other.publication.ready.length > 0) - Number(one.publication.ready.length > 0),
  );
  return (
    <Popover onOpenChange={setOpen} open={open}>
      <PopoverTrigger render={<Button className="lz-arrive tabular-nums" size="sm" />}>
        {amount}
      </PopoverTrigger>
      <PopoverContent align="end" className="grid grid-cols-[minmax(0,1fr)] gap-3" size="lg">
        <div className="grid gap-1">
          <PopoverTitle>{amount}</PopoverTitle>
          <p className="text-control text-muted-foreground">{entryText(rows, formation)}</p>
          {entersToday(rows, { formation, today }) && <NoUndo />}
          <PendingEntries rows={rows} />
        </div>
        <ul className="scrollbar-subtle grid max-h-80 grid-cols-[minmax(0,1fr)] divide-y divide-border-subtle overflow-y-auto pr-2">
          {ordered.map((item) => (
            <PublicationLine key={item.plan.id} {...item} />
          ))}
        </ul>
        <Button
          className="justify-self-end"
          disabled={busy}
          onClick={() =>
            void run(batches).then((done) => {
              if (!done) return;
              setOpen(false);
              onPublished(done);
            })
          }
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
        {rows.length > 0 && (
          <span className="font-normal tabular-nums text-muted-foreground">{rows.length}</span>
        )}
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
              <span className="truncate font-normal" translate="no">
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
          onFeedback={() => say(copyPt.renewalDateChanged)}
          row={dating}
        />
      )}
    </section>
  );
}
