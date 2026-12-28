"use client";

import { useMemo, useRef, useState, type ReactElement } from "react";

import { Check, TriangleAlert } from "lucide-react";

import { Button, cn, InlineSkeleton, SegmentedControl, SegmentedControlItem } from "@lazuli/ui";

import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import { IntentLink } from "~/components/intent-link";
import { weekdays } from "~/features/class-formation/shared";
import { roomHref, useLocation, type Place } from "./location";
import { useKeptScroll, useMemory } from "./memory";
import { roomTitle, type RoomState } from "./model";
import { TEACHING_WEEK, weekOf, type TeachingDay, type WeekPlace } from "./teaching-week";

const SKELETON_HOURS = 6;
const DAY_LETTERS = 3;
const NOON = "12:00";

/** Two ways to see the same rooms. The filter on is the same in both. */
export function ViewSwitch(): ReactElement {
  const { view, setView } = useLocation();
  return (
    <SegmentedControl
      aria-label={copyPt.renewalViewAs}
      className="w-max"
      onValueChange={(value) => setView(value === "semana" ? "semana" : null)}
      size="sm"
      value={view ?? "turmas"}
    >
      <SegmentedControlItem value="turmas">{copyPt.classes}</SegmentedControlItem>
      <SegmentedControlItem value="semana">{copyPt.week}</SegmentedControlItem>
    </SegmentedControl>
  );
}

type Pointed = { id: string | null; point: (id: string | null) => void };

function Slot({
  place: { state, endTime },
  clock: { day, start },
  at,
  pointed,
}: {
  place: WeekPlace;
  clock: { day: TeachingDay; start: string };
  at: Place;
  pointed: Pointed;
}): ReactElement {
  const { room, short, ready } = state;
  const { opened } = useMemory();
  // The teacher has a line of their own here, so PPT does not repeat the name.
  const title = room.scheduleType === "PERSONALIZED" ? copyPt.ppt : roomTitle(room);
  const teacher = room.teacher ?? copyPt.teacherTbd;
  const taken = `${room.taken}/${room.capacity}`;
  return (
    <IntentLink
      aria-label={[
        title,
        `${weekdays[day]}, ${start}–${endTime}`,
        teacher,
        taken,
        short > 0 && formatMessage(copyPt.formatPayMissing, short),
      ]
        .filter(Boolean)
        .join(", ")}
      className={cn(
        "lz-arrive block rounded-md border-l-2 border-border-strong bg-muted px-2 py-1 outline-none transition-colors duration-base hover:bg-accent focus-visible:shadow-focus motion-reduce:transition-none",
        room.scheduleType === "PERSONALIZED" && "border-interactive",
        pointed.id === room.id && "bg-accent",
      )}
      data-focus={room.id}
      href={roomHref(room.id, at)}
      onBlur={() => pointed.point(null)}
      onClick={() => {
        opened.current = room.id;
      }}
      onFocus={() => pointed.point(room.id)}
      onMouseEnter={() => pointed.point(room.id)}
      onMouseLeave={() => pointed.point(null)}
    >
      <span className="flex items-baseline justify-between gap-2">
        <span className="truncate text-control font-semibold">{title}</span>
        <span className="text-caption tabular-nums text-muted-foreground">{endTime}</span>
      </span>
      <span className="flex items-center justify-between gap-2 text-caption text-muted-foreground">
        <span className="truncate">{teacher}</span>
        <span className="flex shrink-0 items-center gap-1 tabular-nums">
          {short > 0 && <TriangleAlert aria-hidden="true" className="size-3 text-warning" />}
          {ready && <Check aria-hidden="true" className="size-3 text-success" />}
          <span key={taken} className="lz-arrive">
            {taken}
          </span>
        </span>
      </span>
    </IntentLink>
  );
}

const HEAD =
  "sticky top-0 z-10 border-b border-border bg-card px-2 py-2 text-left text-caption font-semibold text-muted-foreground";
const CELL = "border-b border-l border-border-subtle p-1 align-top";
/** Only the chosen day fits a narrow screen. */
const onDay = (day: TeachingDay, chosen: TeachingDay): string | false =>
  day !== chosen && "max-lg:hidden";

function DayPicker({
  day,
  choose,
}: {
  day: TeachingDay;
  choose: (day: TeachingDay) => void;
}): ReactElement {
  return (
    <SegmentedControl
      aria-label={copyPt.weekday}
      className="shrink-0 lg:hidden"
      onValueChange={(value) => value && choose(value as TeachingDay)}
      size="sm"
      value={day}
    >
      {TEACHING_WEEK.map((item) => (
        <SegmentedControlItem key={item} value={item}>
          {weekdays[item].slice(0, DAY_LETTERS)}
        </SegmentedControlItem>
      ))}
    </SegmentedControl>
  );
}

function LoadingHours({ day }: { day: TeachingDay }): ReactElement[] {
  return Array.from({ length: SKELETON_HOURS }, (_unused, index) => (
    <tr key={index}>
      <td className="border-b border-border-subtle p-2">
        <InlineSkeleton className="w-9" />
      </td>
      {TEACHING_WEEK.map((item) => (
        <td key={item} className={cn(CELL, onDay(item, day))}>
          <InlineSkeleton className="h-11 w-full" shape="block" />
        </td>
      ))}
    </tr>
  ));
}

function Unscheduled({
  states,
  at,
}: {
  states: readonly RoomState[];
  at: Place;
}): ReactElement | null {
  if (states.length === 0) return null;
  return (
    <section className="lz-arrive flex flex-wrap items-center gap-2 p-3">
      <h2 className="text-caption text-muted-foreground">{copyPt.timetablesToSetOrRevise}</h2>
      {states.map(({ room }) => (
        <Button
          key={room.id}
          data-focus={room.id}
          nativeButton={false}
          render={<IntentLink href={roomHref(room.id, at)} />}
          size="sm"
          variant="secondary"
        >
          {[roomTitle(room), room.teacher].filter(Boolean).join(", ")}
        </Button>
      ))}
    </section>
  );
}

function WeekHead({ day }: { day: TeachingDay }): ReactElement {
  return (
    <thead>
      <tr>
        <th className={cn(HEAD, "w-14")} scope="col">
          {copyPt.time}
        </th>
        {TEACHING_WEEK.map((item) => (
          <th key={item} className={cn(HEAD, onDay(item, day))} scope="col">
            {weekdays[item]}
          </th>
        ))}
      </tr>
    </thead>
  );
}

/** The week of the rooms the filter shows, hour by hour. Each one opens its own page. */
export function Week({
  states,
  place,
}: {
  states: readonly RoomState[] | undefined;
  place: Place;
}): ReactElement {
  const box = useRef<HTMLDivElement>(null);
  const keep = useKeptScroll(box, { id: "central:semana", ready: states !== undefined });
  const [day, setDay] = useState<TeachingDay>("MONDAY");
  const [id, point] = useState<string | null>(null);
  const week = useMemo(() => weekOf(states ?? []), [states]);
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 pb-6">
      <DayPicker choose={setDay} day={day} />
      <div
        ref={box}
        aria-busy={states === undefined}
        className="lz-arrive scrollbar-subtle min-h-0 overflow-auto rounded-lg bg-card"
        data-week
        onScroll={keep}
      >
        <table className="w-full table-fixed border-separate border-spacing-0">
          <caption className="sr-only">{copyPt.usualClassSchedulesPerDayOfTheWeek}</caption>
          <WeekHead day={day} />
          <tbody>
            {states === undefined && <LoadingHours day={day} />}
            {week.hours.map(({ start, byDay }) => (
              <tr key={start} className={cn(!byDay.has(day) && "max-lg:hidden")}>
                <th
                  className="border-b border-border-subtle p-2 align-top text-caption font-normal tabular-nums text-muted-foreground"
                  scope="row"
                >
                  {start}
                </th>
                {TEACHING_WEEK.map((item) => (
                  <td
                    key={item}
                    className={cn(
                      CELL,
                      onDay(item, day),
                      item === "SATURDAY" && start >= NOON && "bg-background",
                    )}
                  >
                    <div className="grid gap-1">
                      {byDay.get(item)?.map((slot) => (
                        <Slot
                          key={slot.state.room.id + slot.endTime}
                          at={place}
                          clock={{ day: item, start }}
                          place={slot}
                          pointed={{ id, point }}
                        />
                      ))}
                    </div>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {states !== undefined && !week.hours.some(({ byDay }) => byDay.has(day)) && (
          <p className="p-3 text-caption text-muted-foreground lg:hidden">
            {copyPt.noClassesThisDayForTheClassesDisplayed}
          </p>
        )}
        <Unscheduled at={place} states={week.unscheduled} />
      </div>
    </div>
  );
}
