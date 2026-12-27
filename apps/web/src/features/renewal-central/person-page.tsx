"use client";

import { useMemo, useRef, type ReactElement, type ReactNode } from "react";

import Link from "next/link";
import { useRouter } from "next/navigation";

import { Badge, Button, cn, InlineSkeleton, RecordPager, type BadgeProps } from "@lazuli/ui";

import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import { IntentLink } from "~/components/intent-link";
import { trpc } from "~/lib/trpc";
import { useCentral, type Central } from "./data";
import { LoadFailure } from "./empty";
import { ConflictNotice } from "./conflict-notice";
import { ContractStep } from "./contract-step";
import { plainReason, useFormation } from "./formation";
import { Frame, GRID } from "./frame";
import { centralHref, personHref, roomHref, useLocation, type PersonList } from "./location";
import { useKeptScroll } from "./memory";
import {
  casesUnder,
  fullDate,
  riskLabel,
  roomStates,
  roomTitle,
  seatKind,
  SETTLED,
  unplacedSeats,
  unplacedUnder,
  type Person,
  type PersonDetail,
  type RoomState,
  type Seat,
  type SeatKind,
} from "./model";
import { ExitPopover, mayLeave } from "./exit-form";
import { OwnerNotes } from "./owner-notes";
import { riskKey, riskName } from "~/features/class-formation/risk-names";
import { mayFlag, RiskFlag } from "./risk-flag";
import { OtherRooms, PersonActions } from "./person-actions";
import { PersonMenu } from "./person-menu";
import { ExitFacts, Facts } from "./person-facts";
import { SeatFace } from "./seat";
import { Seats } from "./seats";
import { homeItem, isGone, roomSentence } from "./shared";
import { Track } from "./track";

type PersonModel = {
  central: Central;
  person: Person | undefined;
  detail: PersonDetail | undefined;
  /** The room in the next semester, with everyone in it. */
  state: RoomState | undefined;
  failed: boolean;
  gone: boolean;
  retry: () => void;
};

function usePerson(id: string): PersonModel {
  const central = useCentral(id);
  const { board, semesterId } = central;
  const query = trpc.semesterOrganization.central.person.useQuery(
    { semesterId, id },
    { enabled: semesterId !== "", retry: (count, error) => !isGone(error) && count < 1 },
  );
  const { data } = query;
  const person = data?.person ?? board?.people.find((item) => item.id === id);
  const states = useMemo(() => (board ? roomStates(board) : []), [board]);
  return {
    central,
    person,
    detail: data,
    state: states.find(({ room }) => room.id === person?.roomId),
    failed: central.failed || (query.isError && !data),
    gone: isGone(query.error) || central.without,
    retry: () => void query.refetch(),
  };
}

function listOf({ central, state }: PersonModel, list: PersonList | null): Seat[] {
  const { board, place } = central;
  if (!board || !list) return [];
  if (list === "sem-turma") return unplacedUnder(place.filter, unplacedSeats(board));
  const seats = state?.seats ?? [];
  return list === "turma" ? seats : casesUnder(place.filter, seats);
}

/** The people around this one in the list it was opened from, and the way to each. */
function useNeighbours(
  id: string,
  model: PersonModel,
): { ids: string[]; index: number; go: (index: number) => void } {
  const router = useRouter();
  const { list } = useLocation();
  const ids = listOf(model, list).map(({ person }) => person.id);
  return {
    ids,
    index: ids.indexOf(id),
    go: (index) => {
      const next = ids.at(index);
      if (next)
        router.replace(personHref(next, { ...model.central.place, list: list ?? undefined }));
    },
  };
}

function PersonPager({ id, model }: { id: string; model: PersonModel }): ReactElement {
  const { ids, index, go } = useNeighbours(id, model);
  return (
    <RecordPager
      index={index}
      nextLabel={copyPt.renewalNextPerson}
      onMove={go}
      previousLabel={copyPt.renewalPreviousPerson}
      total={ids.length}
    />
  );
}

type Tone = NonNullable<BadgeProps["variant"]>;
const STATES: Record<SeatKind, [string, Tone]> = {
  stays: [copyPt.toConfirm, "neutral"],
  unknown: [copyPt.toConfirm, "neutral"],
  confirmed: [copyPt.renewalConfirmed, "success"],
  risk: [copyPt.atRisk, "warning"],
  leaving: [copyPt.renewalLeaves, "destructive"],
  new: [copyPt.renewalNotStudentYet, "info"],
  finishing: [copyPt.lastStage, "info"],
  finished: [copyPt.renewalFinishesCourse, "success"],
};

function StateBadge({ person, kind }: Seat): ReactElement {
  let [label, tone] = STATES[kind];
  if (person.exit?.lastDay)
    label = formatMessage(copyPt.renewalLeavesOn, fullDate(person.exit.lastDay));
  if (kind === "new" && person.entry?.state === "ready")
    [label, tone] = [copyPt.renewalReadyToStart, "success"];
  return (
    <Badge key={label} className="lz-arrive" variant={tone}>
      {label}
    </Badge>
  );
}

/** The reason the team gave says more than that there is one. */
const TEAM_RISK = "Risco informado pela equipe";

/** These have a fact of their own on the page, which says it is missing. */
const TOLD = new Set([
  "Sem nota",
  "Sem frequência",
  "Taxa de matrícula sem informação",
  "Material sem informação",
  "Assinatura sem informação",
  "Sem turma",
]);

/** What the contract still lacks, before and after the publication. */
function ContractSigns({ id }: { id: string }): ReactElement | null {
  const { semesterId } = useCentral(id);
  const row = useFormation(semesterId)?.placements.find((item) => item.id === id);
  if (!row) return null;
  return (
    <>
      {row.warnings.map((reason) => (
        <Badge key={reason} className="lz-arrive" variant="warning">
          {plainReason(reason)}
        </Badge>
      ))}
    </>
  );
}

/** Each open risk with its own reason and the period it is of. */
function RiskPeriods({
  risks,
  settled,
}: Pick<Person, "risks"> & { settled: boolean }): ReactElement[] {
  if (settled) return [];
  return risks.map((risk) => (
    <span key={riskKey(risk)} className="flex flex-wrap items-center gap-2">
      {risk.reason && <Badge>{riskLabel(risk.reason)}</Badge>}
      <span className="text-caption text-muted-foreground">{riskName(risk)}</span>
    </span>
  ));
}

function Signs({ seat, detail }: { seat: Seat; detail: PersonDetail | undefined }): ReactElement {
  const { person } = seat;
  const settled = person.exit !== null || person.finishing === "done";
  const signals = settled
    ? []
    : [...person.hold, ...person.warn].filter(
        (label) => label !== TEAM_RISK || !person.risks.some(({ reason }) => reason),
      );
  const untold = person.gaps.filter((gap) => !TOLD.has(gap) && gap !== person.financeGap);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <StateBadge {...seat} />
      {!person.roomId && !settled && <Badge variant="warning">{copyPt.noClass}</Badge>}
      {!settled && <ContractSigns id={person.id} />}
      {signals.map((label) => (
        <Badge key={label}>{label}</Badge>
      ))}
      <RiskPeriods risks={person.risks} settled={settled} />
      {untold.map((label) => (
        <Badge key={label}>{label}</Badge>
      ))}
      {detail?.awaitingSchoolResponse && (
        <span className="lz-arrive text-caption text-muted-foreground">
          {copyPt.renewalNoSchoolAnswer}
        </span>
      )}
    </div>
  );
}

/** The profile's own way back leads here again, with the same list. */
function useProfileHref({ id, studentId }: Person): string {
  const { semester, filter, view, list } = useLocation();
  const back = personHref(id, { semester, filter, view, list: list ?? undefined });
  return `/alunos/${studentId}?${new URLSearchParams({ voltar: back }).toString()}`;
}

function Identity({
  seat,
  detail,
}: {
  seat: Seat;
  detail: PersonDetail | undefined;
}): ReactElement {
  const { person } = seat;
  const href = useProfileHref(person);
  return (
    <div className="flex min-h-24 items-center gap-5">
      <SeatFace key={person.id} seat={seat} size="2xl" />
      <div className="grid min-w-0 gap-2">
        <div className="flex flex-wrap items-baseline gap-x-4">
          <h1
            className="font-display text-h1 font-medium text-heading outline-none"
            tabIndex={-1}
            translate="no"
          >
            {person.name}
          </h1>
          <Button nativeButton={false} render={<Link href={href} />} size="inline" variant="link">
            {person.entry ? copyPt.renewalSeeRecord : copyPt.renewalSeeProfile}
          </Button>
        </div>
        <Signs detail={detail} seat={seat} />
      </div>
    </div>
  );
}

/** "Falta" only when something is known to be owed, not when nothing is known. */
function entryTitle({ enrollment, material, signature }: NonNullable<Person["entry"]>): string {
  const owed = [enrollment, material, signature].some(
    (item) => item && item.state !== "unknown" && !SETTLED.has(item.state),
  );
  return owed ? copyPt.renewalMissingToBecomeStudent : copyPt.renewalToBecomeStudent;
}

function Summary({ person, detail }: Pick<PersonModel, "person" | "detail">): ReactElement {
  return (
    <section aria-label={copyPt.status} className="grid gap-5 rounded-lg bg-card p-4">
      {person ? (
        <Identity detail={detail} seat={{ person, kind: seatKind(person) }} />
      ) : (
        <div className="flex min-h-24 items-center gap-5">
          <InlineSkeleton className="size-24" />
          <div className="grid gap-3">
            <InlineSkeleton className="h-6 w-64" shape="block" />
            <InlineSkeleton className="h-5.5 w-24" shape="block" />
          </div>
        </div>
      )}
      {person?.entry && !person.exit && (
        <h2 className="-mb-2 text-h3 font-semibold">{entryTitle(person.entry)}</h2>
      )}
      <Facts person={person} />
      {person && (
        <div className="empty:hidden">
          <ContractStep key={person.id} person={person} />
        </div>
      )}
      {person && <ExitFacts person={person} />}
    </section>
  );
}

function InRoom({
  id,
  state,
  central,
}: {
  id: string;
  state: RoomState;
  central: Central;
}): ReactElement {
  return (
    <section aria-label={copyPt.inClass2} className="grid gap-3 rounded-lg bg-card p-4">
      <p className="flex h-6 items-center justify-between gap-2">
        <Button
          className="min-h-0 text-foreground"
          nativeButton={false}
          render={<IntentLink href={roomHref(state.room.id, central.place)} />}
          size="inline"
          variant="link"
        >
          <span className="truncate text-h3">{roomTitle(state.room)}</span>
        </Button>
        <span className="text-caption tabular-nums text-muted-foreground">
          {state.room.taken}/{state.room.capacity}
        </span>
      </p>
      <Seats current={id} place={central.place} semesterId={central.semesterId} state={state} />
    </section>
  );
}

function leadText({ person, state }: PersonModel): ReactNode {
  if (!person) return <InlineSkeleton className="w-72" />;
  if (state) return roomSentence(state.room);
  return person.stage
    ? formatMessage(copyPt.renewalStageNoRoom, person.stage)
    : copyPt.renewalStageMissing;
}

function Content({ id, model }: { id: string; model: PersonModel }): ReactElement {
  const { central, person, detail, state } = model;
  const formation = useFormation(central.semesterId);
  const row = formation?.placements.find((item) => item.id === id);
  const box = useRef<HTMLDivElement>(null);
  const keep = useKeptScroll(box, { id: `person:${id}`, ready: person !== undefined });
  return (
    <div
      ref={box}
      className="scrollbar-subtle -mx-4 min-h-0 flex-1 overflow-y-auto px-4 pb-6 sm:-mx-6 sm:px-6"
      onScroll={keep}
    >
      <div className={cn(GRID, "items-start")}>
        <div className="grid gap-4 sm:col-span-2 xl:col-span-3">
          <Summary detail={detail} person={person} />
          {person && <OwnerNotes owner={{ studentId: person.studentId }} title={copyPt.notes} />}
        </div>
        <aside className="grid gap-4 sm:col-span-2 lg:col-span-1">
          {row && formation && <ConflictNotice formation={formation} row={row} />}
          {state && <InRoom central={central} id={id} state={state} />}
          {person && central.board && (
            <OtherRooms
              board={central.board}
              detail={detail}
              person={person}
              semesterId={central.semesterId}
            />
          )}
          {detail && <Track detail={detail} />}
        </aside>
      </div>
    </div>
  );
}

function Actions({
  id,
  model,
  person,
}: {
  id: string;
  model: PersonModel;
  person: Person;
}): ReactElement {
  const { ids, index, go } = useNeighbours(id, model);
  const next = index >= 0 && index < ids.length - 1 ? () => go(index + 1) : undefined;
  const { board, semesterId } = model.central;
  const formation = useFormation(semesterId);
  const pool = board?.people ?? [];
  const exit = mayLeave(person) ? (
    <ExitPopover key={`exit-${person.id}`} people={[person]} pool={pool} semesterId={semesterId} />
  ) : (
    person.exit &&
    person.exitFlow === "central" && (
      <ExitPopover
        key={`complete-${person.id}`}
        existing={person}
        people={[person]}
        pool={pool}
        semesterId={semesterId}
      />
    )
  );
  const extra = (
    <>
      <PersonMenu
        key={`menu-${person.id}`}
        formation={formation}
        person={person}
        today={board?.today}
      />
      {mayFlag(person) && (
        <RiskFlag key={`risk-${person.id}`} person={person} semesterId={semesterId} />
      )}
      {exit}
    </>
  );
  return <PersonActions extra={extra} next={next} person={person} semesterId={semesterId} />;
}

/** Level 3: what is known about this person? */
export function PersonPage({ id }: { id: string }): ReactElement {
  const model = usePerson(id);
  const { central, person, state, failed, gone, retry } = model;
  const { place } = central;
  const items = [homeItem(central)];
  if (state)
    items.push({
      id: state.room.id,
      label: roomTitle(state.room),
      render: <Link href={roomHref(state.room.id, place)} />,
    });
  return (
    <Frame
      actions={person && <Actions id={id} model={model} person={person} />}
      central={central}
      id={id}
      lead={
        <p className="truncate text-control text-muted-foreground">{!gone && leadText(model)}</p>
      }
      pager={<PersonPager id={id} model={model} />}
      path={{ items }}
      ready={person !== undefined || gone}
    >
      {failed || gone ? (
        <LoadFailure
          retry={retry}
          {...(gone ? { title: copyPt.renewalPersonGone, home: centralHref(place) } : {})}
        />
      ) : (
        <Content key={id} id={id} model={model} />
      )}
    </Frame>
  );
}
