"use client";

import { useMemo, useRef, useState, type ReactElement, type ReactNode } from "react";

import { cn, SegmentedControl, SegmentedControlItem } from "@lazuli/ui";

import copyPt from "../../i18n/pt";
import { BalanceButton } from "./balance";
import { useCentral, type Central } from "./data";
import { ClosedRooms } from "./closed-rooms";
import { FormClass, NewClass } from "./form-class";
import { useFormation, type OrganizationBoard } from "./formation";
import { WaitingLeads } from "./leads";
import { FilterEmpty, LoadFailure, MissingStep } from "./empty";
import { Frame, GRID } from "./frame";
import { ExitPopover } from "./exit-form";
import { GapsButton } from "./gaps-button";
import { IncludeStudent, UndatedIntakes } from "./include-student";
import { LeftOutHost } from "./left-out";
import { useLocation } from "./location";
import { useChosen, useKeptScroll } from "./memory";
import {
  countsPeople,
  filterAmount,
  isOver,
  matchesFilter,
  roomStates,
  unplacedSeats,
  unplacedUnder,
  type Board,
  type Filter,
  type RoomState,
  type Seat,
} from "./model";
import { useReorder } from "./motion";
import { DragLayer } from "./drag";
import { bringsFrom, PrepareButton } from "./prepare-button";
import { ReviewDialog, type Review } from "./review";
import { RoomCard } from "./room-card";
import { ChosenRooms, type RoomChoice } from "./room-choice";
import { SemesterSwitch } from "./semester-switch";
import { SettingsButton } from "./settings";
import { formationTitle } from "./shared";
import { UnplacedCard } from "./unplaced-card";
import { ViewSwitch, Week } from "./week";

const SKELETON_ROOMS = 12;
const OPTIONS: readonly [Filter, string][] = [
  ["todas", copyPt.allFeminine],
  ["atencao", copyPt.renewalNeedAttention],
  ["saem", copyPt.analyticsForecastLeaving],
  ["novos", copyPt.analyticsForecastEntrants],
  ["concluem", copyPt.renewalFinishing],
  ["prontas", copyPt.renewalReadyOnes],
];

type School = { states: RoomState[]; unplaced: Seat[]; seats: Seat[] };
const schoolOf = (board: Board): School => {
  const states = roomStates(board);
  const unplaced = unplacedSeats(board);
  return { states, unplaced, seats: [...states.flatMap((state) => state.seats), ...unplaced] };
};

export function Filters({ school }: { school: School | undefined }): ReactElement {
  const { filter, setFilter } = useLocation();
  const amount = (id: Filter): number => (school ? filterAmount(id, school) : 0);
  return (
    // Relative, so the hidden texts scroll in here instead of widening the page.
    <div className="relative max-w-full overflow-x-auto">
      <SegmentedControl
        aria-label={copyPt.renewalShowRooms}
        className="w-max max-w-none *:shrink-0 *:basis-auto"
        disabled={school === undefined}
        onValueChange={(value) => setFilter((value as Filter | null) ?? "todas")}
        size="sm"
        value={filter}
      >
        {OPTIONS.filter(([id]) => id !== "concluem" || amount(id) > 0 || filter === id).map(
          ([id, label]) => (
            <SegmentedControlItem key={id} value={id}>
              {label}
              <span className="ml-1.5 min-w-4 text-left tabular-nums">
                {school && (
                  <span key={amount(id)} className="lz-arrive inline-block">
                    {amount(id)}
                  </span>
                )}
              </span>
              <span className="sr-only">
                {countsPeople(id) ? copyPt.renewalPeopleUnit : copyPt.classes2}
              </span>
            </SegmentedControlItem>
          ),
        )}
      </SegmentedControl>
    </div>
  );
}

type Visible = { rooms: RoomState[]; unplaced: Seat[]; notPlaced: number };
function visibleUnder(
  filter: Filter,
  { school, board }: { school: School; board: Board },
): Visible {
  const everyone = filter === "todas" || filter === "faltando";
  return {
    rooms: school.states.filter((state) => matchesFilter(filter, state)),
    unplaced: unplacedUnder(filter, school.unplaced),
    notPlaced: everyone ? board.unprepared.length : 0,
  };
}

/**
 * Everyone who waits for a class in one card, and the way in for who is not in the semester.
 * Leads and entries without a date show only when the page shows everyone.
 */
function Waiting({
  central: { place, semesterId, board },
  visible,
  formation,
}: {
  central: Central;
  /** Absent under a filter, which is only about who is in the semester. */
  formation: OrganizationBoard | undefined;
  visible: Visible;
}): ReactElement {
  const everyone = place.filter === "todas" || place.filter === "faltando";
  return (
    <UnplacedCard
      action={
        <>
          {board && everyone && <PrepareButton board={board} semesterId={semesterId} />}
          {formation && <FormClass formation={formation} place={place} />}
          {formation && board && !isOver(board) && <IncludeStudent formation={formation} />}
        </>
      }
      notPlaced={visible.notPlaced}
      source={bringsFrom(board)}
      place={place}
      seats={visible.unplaced}
      semesterId={semesterId}
      waiting={
        formation && (
          <div className="grid justify-items-start">
            <WaitingLeads formation={formation} place={place} />
            <UndatedIntakes />
          </div>
        )
      }
    />
  );
}

function Rooms({
  central,
  central: { place, semesterId },
  visible,
  choice,
  formation,
}: {
  central: Central;
  formation: OrganizationBoard | undefined;
  visible: Visible | undefined;
  choice: RoomChoice;
}): ReactElement {
  const box = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const keep = useKeptScroll(box, { id: `central:${place.filter}`, ready: visible !== undefined });
  const whole = place.filter === "todas" ? formation : undefined;
  const someone =
    visible !== undefined &&
    (whole !== undefined || visible.unplaced.length + visible.notPlaced > 0);
  useReorder(
    list,
    visible ? [someone, ...visible.rooms.map(({ room }) => room.id)].join(",") : "loading",
  );
  return (
    <div
      ref={box}
      aria-busy={visible === undefined}
      className="scrollbar-subtle -mx-4 min-h-0 flex-1 overflow-y-auto px-4 pb-6 sm:-mx-6 sm:px-6"
      data-scroll
      onScroll={keep}
    >
      <ul ref={list} className={GRID}>
        {visible && someone && <Waiting central={central} formation={whole} visible={visible} />}
        {visible
          ? visible.rooms.map((state) => (
              <RoomCard
                key={state.room.id}
                choice={choice}
                place={place}
                semesterId={semesterId}
                state={state}
              />
            ))
          : Array.from({ length: SKELETON_ROOMS }, (_unused, index) => (
              <RoomCard key={index} place={place} semesterId={semesterId} state={undefined} />
            ))}
      </ul>
      {whole && <ClosedRooms formation={whole} place={place} />}
    </div>
  );
}

/** In the week only rooms have a place; who has none is in the other view. */
function isEmpty(visible: Visible | undefined, view: "semana" | null): boolean {
  if (!visible || visible.rooms.length > 0) return false;
  return view !== null || visible.unplaced.length + visible.notPlaced === 0;
}

function Body({
  central,
  school,
  choice,
  formation,
}: {
  central: Central;
  formation: OrganizationBoard | undefined;
  school: School | undefined;
  choice: RoomChoice;
}): ReactElement {
  const { filter, setFilter, view } = useLocation();
  const { board, failed, without, retry } = central;
  const visible = useMemo(
    () => (school && board ? visibleUnder(filter, { school, board }) : undefined),
    [board, filter, school],
  );
  if (failed) return <LoadFailure retry={retry} />;
  if (without || board?.rooms.length === 0)
    return <MissingStep central={central} formation={formation} />;
  if (isEmpty(visible, view))
    return (
      <FilterEmpty
        evaluated={board?.evaluated ?? 0}
        filter={filter}
        showAll={() => setFilter("todas")}
      />
    );
  if (view === "semana") return <Week place={central.place} states={visible?.rooms} />;
  return <Rooms central={central} choice={choice} formation={formation} visible={visible} />;
}

function SchoolActions({
  board,
  central: { semesterId, place },
  chosen,
}: {
  board: Board | undefined;
  central: Central;
  chosen: ReactNode;
}): ReactElement {
  const { filter, setFilter } = useLocation();
  return (
    <>
      {board && (
        <GapsButton
          amount={board.missing}
          on={filter === "faltando"}
          toggle={() => setFilter(filter === "faltando" ? "todas" : "faltando")}
        />
      )}
      {board && board.today < board.semester.start && (
        <ExitPopover people={[]} pool={board.people} semesterId={semesterId} />
      )}
      {board && !isOver(board) && <NewClass place={place} semesterId={semesterId} />}
      {chosen}
    </>
  );
}

/** Level 1: which rooms need me? */
export function CentralPage(): ReactElement {
  const central = useCentral();
  const { board, semesterId } = central;
  const formation = useFormation(semesterId);
  const school = useMemo(() => board && schoolOf(board), [board]);
  const [review, setReview] = useState<Review | null>(null);
  const [picked, setPicked] = useChosen("central:rooms");
  const choice: RoomChoice = {
    picked,
    toggle: (id, on) => setPicked(on ? [...picked, id] : picked.filter((one) => one !== id)),
    review: setReview,
  };
  const chosen = school && board && (
    <ChosenRooms
      choice={{
        ...choice,
        review: (next) => {
          setReview(next);
          setPicked([]);
        },
      }}
      formation={formation}
      setPicked={setPicked}
      states={school.states}
      today={board.today}
    />
  );
  const blank = central.failed || central.without || board?.rooms.length === 0;
  return (
    <Frame
      actions={blank ? null : <SchoolActions board={board} central={central} chosen={chosen} />}
      central={central}
      id="central"
      lead={
        <div className={cn("flex min-w-0 flex-wrap items-center gap-2", blank && "invisible")}>
          <Filters school={school} />
          <ViewSwitch />
        </div>
      }
      path={{
        title: formationTitle(board),
        children: <SemesterSwitch semesterId={semesterId} />,
      }}
      ready={board !== undefined || blank}
      tools={
        <>
          <BalanceButton
            disabled={board === undefined}
            onOpen={() => setReview({ title: copyPt.theWholeSchool, only: "balance" })}
          />
          <SettingsButton board={board} semesterId={semesterId} />
        </>
      }
    >
      <LeftOutHost key={semesterId} semesterId={semesterId}>
        <Body central={central} choice={choice} formation={formation} school={school} />
      </LeftOutHost>
      <DragLayer board={board} semesterId={semesterId} />
      <ReviewDialog
        board={board}
        onClose={() => setReview(null)}
        review={review}
        semesterId={semesterId}
      />
    </Frame>
  );
}
