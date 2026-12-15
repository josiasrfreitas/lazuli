"use client";
import copyPt from "../i18n/pt.json";
import { useEffect, useState, type ReactElement, type Dispatch, type SetStateAction } from "react";
import { cn } from "../lib/utils";
import { CalendarSurface } from "./schedule-calendar/surface";
import { CalendarToolbar } from "./schedule-calendar/toolbar";
import { CalendarFooter } from "./schedule-calendar/footer";
import type {
  CalendarEvent,
  CalendarInterval,
  ScheduleCalendarProps,
} from "./schedule-calendar/types";
import { selectionError } from "./schedule-calendar/model";
export {
  getScheduleCalendarRange,
  getScheduleCalendarNavigation,
} from "./schedule-calendar/date-window";
import {
  calendarDateError,
  clampCalendarDate,
  getScheduleCalendarRange,
} from "./schedule-calendar/date-window";
export type {
  CalendarDateRange,
  CalendarDateWindow,
  CalendarView,
  CalendarEvent,
  CalendarInterval,
  CalendarBlockedInterval,
  CalendarBackgroundInterval,
  CalendarRangeSelection,
  CalendarEventRenderContext,
  ScheduleCalendarProps,
} from "./schedule-calendar/types";

function adaptEvents<Event extends CalendarEvent>(
  props: ScheduleCalendarProps<Event>,
): ScheduleCalendarProps {
  const source = new Map(props.events.map((event) => [event.id, event]));
  // Layout sees only the shared event contract. Renderers/callbacks retain the original event type.
  return {
    ...props,
    onEventActivate: (event) => {
      const original = source.get(event.id);
      if (original) props.onEventActivate?.(original);
    },
    ...(props.renderEvent
      ? {
          renderEvent: (event, context) => {
            const original = source.get(event.id);
            return original ? props.renderEvent?.(original, context) : null;
          },
        }
      : { renderEvent: undefined }),
  };
}
export function ScheduleCalendar<Event extends CalendarEvent>(
  props: ScheduleCalendarProps<Event>,
): ReactElement {
  const [message, setMessage] = useCalendarMessage(props);
  const selected = props.rangeSelection?.value;
  const status = props.status ?? "ready";
  const range = getScheduleCalendarRange(props);
  const selection = boundedSelection(props);
  const surface = adaptEvents({
    ...props,
    date: clampCalendarDate(props.date, props),
    rangeSelection: selection,
    onDateChange: (date) => props.onDateChange(clampCalendarDate(date, props)),
  });
  function select(range: CalendarInterval): void {
    if (!selection || status !== "ready") return;
    const error = selectionError(range, selection);
    setMessage(error);
    if (!error) selection.onSelect(range);
  }
  const feedback = selectionFeedback(message, selected);
  const emptyMessageOnly = showEmptyMessage(props, range);
  return (
    <div
      className={cn("lz-schedule-calendar", props.className)}
      data-density={props.density ?? "comfortable"}
      data-empty-display={emptyMessageOnly ? "message" : undefined}
    >
      {props.toolbar !== false && <CalendarToolbar {...surface} />}
      {!emptyMessageOnly && (
        <div className="lz-calendar-frame">
          <CalendarSurface
            key={`${props.view}:${range.from}:${range.through}`}
            {...surface}
            onSelectRange={select}
            onRejected={setMessage}
          />
          {status === "loading" && (
            // The grid stays drawn underneath; a few of its slots breathe as placeholder events.
            <div className="lz-calendar-loading" role="status">
              <span className="sr-only">{copyPt.loadingSchedule}</span>
            </div>
          )}
        </div>
      )}
      <CalendarFooter props={surface} message={feedback} onSelect={select} />
    </div>
  );
}

function boundedSelection(
  props: Pick<ScheduleCalendarProps, "rangeSelection" | "minDate" | "maxDate">,
): ScheduleCalendarProps["rangeSelection"] {
  return (
    props.rangeSelection && {
      ...props.rangeSelection,
      getError: (value: CalendarInterval) =>
        calendarDateError(value.date, props) ?? props.rangeSelection?.getError?.(value),
    }
  );
}
function selectionFeedback(
  message: string | undefined,
  selected: CalendarInterval | null | undefined,
): string | undefined {
  return (
    message ??
    (selected
      ? `Selecionado: ${selected.date.split("-").toReversed().join("/")}, ${selected.startTime}–${selected.endTime}.`
      : undefined)
  );
}

function showEmptyMessage<Event extends CalendarEvent>(
  props: ScheduleCalendarProps<Event>,
  range: ReturnType<typeof getScheduleCalendarRange>,
): boolean {
  return (
    props.emptyDisplay === "message" &&
    !props.rangeSelection &&
    (props.status ?? "ready") === "ready" &&
    !props.events.some((event) => event.date >= range.from && event.date <= range.through)
  );
}

function useCalendarMessage<Event extends CalendarEvent>(
  props: ScheduleCalendarProps<Event>,
): [string | undefined, Dispatch<SetStateAction<string | undefined>>] {
  const [message, setMessage] = useState<string>();
  const selected = props.rangeSelection?.value;
  useEffect(
    () => setMessage(undefined),
    [props.date, props.view, selected?.date, selected?.startTime, selected?.endTime],
  );
  return [message, setMessage];
}
