"use client";

import { useMemo, useState, type ReactElement, type ReactNode } from "react";

import { UserSearch } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { Badge, Button, EmptyState, InlineSkeleton, RecordPager } from "@lazuli/ui";

import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import { formationUrl } from "~/features/class-organization/links";
import { trpc } from "~/lib/trpc";
import { AsideLayout } from "./aside-layout";
import { useCentral, type Central } from "./data";
import { LoadFailure } from "./empty";
import { Frame } from "./frame";
import { GapsButton } from "./gaps-button";
import { centralHref, personHref, roomHref } from "./location";
import {
  counted,
  matchesFilter,
  roomState,
  roomStates,
  roomTitle,
  seatNote,
  unplacedSeats,
  type Board,
  type Person,
  type Room,
  type RoomState,
  type Seat,
} from "./model";
import { OwnerNotes } from "./owner-notes";
import { Case, Ready, Shortage } from "./room-card";
import { RoomSeats } from "./room-seats";
import { ExitPopover, mayLeave } from "./exit-form";
import { useChosen } from "./memory";
import { DragLayer } from "./drag";
import { ReviewDialog, type Review } from "./review";
import { sectionsOf } from "./review-sections";
import { SelectionBar } from "./selection-bar";
import { homeItem, isGone, roomSentence } from "./shared";

type RoomModel = {
  central: Central;
  state: RoomState | undefined;
  settings: Board["settings"] | undefined;
  failed: boolean;
  /** It was closed, or belongs to another semester. */
  gone: boolean;
  retry: () => void;
};

/** What the school already brought is on screen at once; the room itself arrives over it. */
function useRoom(id: string): RoomModel {
  const central = useCentral();
  const { board, semesterId } = central;
  const query = trpc.semesterOrganization.central.room.useQuery(
    { semesterId, roomId: id },
    { enabled: semesterId !== "", retry: (count, error) => !isGone(error) && count < 1 },
  );
  const { data } = query;
  const state = useMemo(() => {
    if (data) return roomState(data.room, { people: data.people, minimum: data.settings.minimum });
    const room = board?.rooms.find((item) => item.id === id);
    const people = board?.people.filter((person) => person.roomId === id) ?? [];
    return board && room && roomState(room, { people, minimum: board.settings.minimum });
  }, [board, data, id]);
  return {
    central,
    state,
    settings: data?.settings ?? board?.settings,
    failed: central.failed || (query.isError && !data),
    gone: isGone(query.error) || central.without,
    retry: () => void query.refetch(),
  };
}
/** The other rooms of the list this one was opened from. */
function RoomPager({ id, central }: { id: string; central: Central }): ReactElement | null {
  const router = useRouter();
  const { board, place } = central;
  const ids = useMemo(
    () =>
      board
        ? roomStates(board)
            .filter((state) => matchesFilter(place.filter, state))
            .map(({ room }) => room.id)
        : [],
    [board, place.filter],
  );
  return (
    <RecordPager
      index={ids.indexOf(id)}
      nextLabel={copyPt.renewalNextRoom}
      onMove={(index) => {
        const next = ids.at(index);
        if (next) router.replace(roomHref(next, place));
      }}
      previousLabel={copyPt.renewalPreviousRoom}
      total={ids.length}
    />
  );
}

/** A published room has its own page; until then it only exists in the class setup. */
function SystemRoom({ room }: { room: Room }): ReactElement | null {
  if (!room.classId) return null;
  return (
    <>
      <Badge className="shrink-0">{copyPt.published}</Badge>
      <Button
        nativeButton={false}
        render={<Link href={`/turmas/${room.classId}`} />}
        size="inline"
        variant="link"
      >
        {copyPt.viewClass}
      </Button>
    </>
  );
}

function LeadText({
  state,
  children,
}: {
  state: RoomState | undefined;
  children: ReactNode;
}): ReactElement {
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1">
      {state ? (
        <p className="truncate text-control text-muted-foreground">{roomSentence(state.room)}</p>
      ) : (
        <InlineSkeleton className="w-72" />
      )}
      {children}
    </div>
  );
}

function Taken({ room }: { room: Room | undefined }): ReactElement {
  if (!room)
    return (
      <p className="flex items-baseline gap-2">
        <InlineSkeleton className="h-10 w-12" shape="block" />
        <InlineSkeleton className="w-20" />
      </p>
    );
  return (
    <p className="flex items-baseline gap-2">
      <strong
        key={room.taken}
        className="lz-arrive font-display text-display font-medium lining-nums tabular-nums"
      >
        {room.taken}
      </strong>
      <span className="text-control text-muted-foreground">
        {formatMessage(copyPt.renewalOfSeats, room.capacity)}
      </span>
    </p>
  );
}

/** Does the room stand? One figure, and what it lacks only when it does not. */
function Occupancy({ state, settings }: Pick<RoomModel, "state" | "settings">): ReactElement {
  const unsure = settings !== undefined && state?.short === 0 && state.room.belowMinimum;
  return (
    <section aria-label={copyPt.occupancy} className="grid gap-1 rounded-lg bg-card p-4">
      <div className="flex h-13 items-end justify-between">
        <Taken room={state?.room} />
        {state && (
          <span className="mb-2">
            <Shortage state={state} />
            {state.ready && <Ready />}
          </span>
        )}
      </div>
      {unsure && (
        <p className="lz-arrive text-caption text-muted-foreground">
          {formatMessage(copyPt.renewalCertainOf, state.room.certain, settings.minimum)}
        </p>
      )}
    </section>
  );
}

/** Who has no room and is on the same stage as this one. */
function WaitingForSeat({ room, central }: { room: Room; central: Central }): ReactElement {
  const { board, place, semesterId } = central;
  const waiting = useMemo<Seat[] | undefined>(
    () =>
      board &&
      unplacedSeats(board).filter(
        ({ person }) => !person.exit && person.stageId !== null && person.stageId === room.stageId,
      ),
    [board, room.stageId],
  );
  return (
    <section className="grid content-start gap-3 rounded-lg bg-card p-4 lg:min-h-0 lg:grid-rows-[auto_minmax(0,1fr)]">
      <h2 className="text-h3 font-semibold">{copyPt.renewalWaitingForSeat}</h2>
      {waiting === undefined && <InlineSkeleton className="w-40" />}
      {waiting?.length === 0 && (
        <EmptyState className="py-4" icon={<UserSearch />} title={copyPt.renewalNobodyWaiting} />
      )}
      {waiting && waiting.length > 0 && (
        <ul className="scrollbar-subtle grid content-start gap-1 overflow-y-auto">
          {waiting.map((seat) => (
            <Case
              key={seat.person.id}
              href={personHref(seat.person.id, { ...place, list: "sem-turma" })}
              note={seatNote(seat)}
              seat={seat}
              semesterId={semesterId}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

function SetupLink({ id, semesterId }: { id: string; semesterId: string }): ReactElement {
  return (
    <Button
      nativeButton={false}
      render={<Link href={formationUrl({ semestre: semesterId, turma: id })} />}
      size="sm"
      variant="secondary"
    >
      {copyPt.renewalOpenSetup}
    </Button>
  );
}

/** Once published, the class carries its own notes and the ones written before. */
const roomOwner = ({ id, classId }: Room): { classId: string } | { planId: string } =>
  classId ? { classId } : { planId: id };

function Failure({
  central,
  gone,
  retry,
}: {
  central: Central;
  gone: boolean;
  retry: () => void;
}): ReactElement {
  return (
    <LoadFailure
      retry={retry}
      {...(gone ? { title: copyPt.renewalRoomGone, home: centralHref(central.place) } : {})}
    />
  );
}

/** What the picked people can do together: the review first, before any confirmation. */
function PickedBar({
  board,
  chosen,
  clear,
  onReview,
  semesterId,
}: {
  board: Board;
  chosen: Person[];
  clear: () => void;
  onReview: (review: Review) => void;
  semesterId: string;
}): ReactElement {
  const leaving = chosen.filter((person) => mayLeave(person));
  return (
    <SelectionBar
      clear={clear}
      confirm={(people) => {
        onReview({
          title: counted(people.length, [copyPt.value1Student, copyPt.formatStudents]),
          studentIds: chosen.map((person) => person.studentId),
          only: "confirm",
        });
        clear();
      }}
      extra={
        leaving.length > 0 && (
          <ExitPopover
            onDone={clear}
            people={leaving}
            pool={board.people}
            semesterId={semesterId}
            side="top"
          />
        )
      }
      people={chosen}
      rooms={board.rooms}
      semesterId={semesterId}
    />
  );
}

function ConfirmRoom({
  state,
  onReview,
}: {
  state: RoomState;
  onReview: (review: Review) => void;
}): ReactElement | null {
  const ready = sectionsOf(state.seats.map(({ person }) => person)).ready.length;
  if (ready === 0) return null;
  return (
    <Button
      className="lz-arrive min-w-32 tabular-nums"
      onClick={() =>
        onReview({ title: roomTitle(state.room), roomIds: [state.room.id], only: "confirm" })
      }
      size="sm"
    >
      {formatMessage(copyPt.renewalConfirmPerson, ready)}
    </Button>
  );
}

function RoomAside({ model: { central, state, settings } }: { model: RoomModel }): ReactElement {
  return (
    <>
      <Occupancy settings={settings} state={state} />
      {state && <WaitingForSeat central={central} room={state.room} />}
    </>
  );
}

function Content({
  id,
  model,
  gaps,
  onReview,
}: {
  id: string;
  model: RoomModel;
  gaps: boolean;
  onReview: (review: Review) => void;
}): ReactElement {
  const { central, state, failed, gone, retry } = model;
  const [picked, setPicked] = useChosen(`room:${id}`);
  const chosen = (state?.seats ?? [])
    .map(({ person }) => person)
    .filter((person) => picked.includes(person.id));
  if (gone || failed) return <Failure central={central} gone={gone} retry={retry} />;
  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <AsideLayout
        aside={<RoomAside model={model} />}
        id={state?.room.id ?? ""}
        label={copyPt.renewalStudentsAndNotes}
        ready={state !== undefined}
      >
        <section className="rounded-lg bg-card p-4">
          <RoomSeats
            gaps={gaps}
            onPick={(person, on) =>
              setPicked(on ? [...picked, person] : picked.filter((item) => item !== person))
            }
            picked={picked}
            place={central.place}
            semesterId={central.semesterId}
            state={state}
          />
        </section>
        {state && <OwnerNotes owner={roomOwner(state.room)} title={copyPt.renewalRoomNotes} />}
      </AsideLayout>
      <DragLayer
        board={central.board}
        chosen={picked}
        release={(ids) => setPicked(picked.filter((one) => !ids.includes(one)))}
        roomId={id}
        semesterId={central.semesterId}
      />
      {central.board && chosen.length > 0 && (
        <PickedBar
          board={central.board}
          chosen={chosen}
          clear={() => setPicked([])}
          onReview={onReview}
          semesterId={central.semesterId}
        />
      )}
    </div>
  );
}

/** Level 2: who stays in this room? */
export function RoomPage({ id }: { id: string }): ReactElement {
  const model = useRoom(id);
  const { central, state, gone } = model;
  const [narrowed, setNarrowed] = useState(central.place.filter === "faltando");
  const lacking = state?.room.missing ?? 0;
  const gaps = narrowed && lacking > 0;
  const [review, setReview] = useState<Review | null>(null);
  const lead = (
    <LeadText state={state}>
      <GapsButton amount={lacking} on={gaps} toggle={() => setNarrowed(!gaps)} />
    </LeadText>
  );
  return (
    <Frame
      actions={
        state && (
          <>
            <SetupLink id={id} semesterId={central.semesterId} />
            <ConfirmRoom onReview={setReview} state={state} />
          </>
        )
      }
      central={central}
      id={id}
      lead={gone ? null : lead}
      pager={<RoomPager central={central} id={id} />}
      path={{
        items: [homeItem(central)],
        title: state && roomTitle(state.room),
        children: state && <SystemRoom room={state.room} />,
      }}
      ready={state !== undefined || gone}
    >
      <Content key={id} gaps={gaps} id={id} model={model} onReview={setReview} />
      <ReviewDialog
        board={central.board}
        onClose={() => setReview(null)}
        review={review}
        semesterId={central.semesterId}
      />
    </Frame>
  );
}
