"use client";
import copyPt from "../../i18n/pt.json";
import { useId, type CSSProperties, type ReactElement } from "react";
import { RefreshCw } from "lucide-react";
import { Button } from "../button";
import { CalendarGrid } from "./grid";
import { calendarRangeDates, getScheduleCalendarRange } from "./date-window";
import {
  CalendarBlock,
  CalendarBlockWrapper,
  CalendarInteraction,
  type Interaction,
} from "./interaction";
import {
  gridBehavior,
  gridTimes,
  useCalendarSurface,
  type SurfaceProps,
  type SurfaceLayout,
} from "./surface-model";
import type { WeeklyBlock } from "./weekly-blocks";
import { weeklyLaneGeometry } from "./weekly-layout";
import { useExpandedDayGrow } from "./use-expanded-day-grow";
const DAYS_PER_WEEK = 7;
const COMPACT_DAY_WIDTH = 84;
const COMFORTABLE_DAY_WIDTH = 203;
const TIME_AXIS_WIDTH = 52;
const EVENT_MIN_WIDTH = 164;
const PERCENT = 100;
const components = { event: CalendarBlock, eventWrapper: CalendarBlockWrapper };

function interaction(
  props: SurfaceProps,
  { layout, expandedDayWidth }: { layout: SurfaceLayout; expandedDayWidth: number },
): Interaction {
  return {
    expandedId: layout.activeId,
    expandedDayWidth,
    selectedId: props.selectedEventId,
    view: props.view,
    keepExpanded: Boolean(props.keepExpanded),
    expand:
      props.rangeSelection || props.expandEvents === false
        ? (id: string | null) => {
            if (id === null) layout.hover.expand(null);
          }
        : layout.hover.expand,
    onOpen: (event: Parameters<NonNullable<SurfaceProps["onEventActivate"]>>[0]) =>
      props.onEventActivate?.(event),
    renderEvent: props.renderEvent,
    onOverflow: (event: WeeklyBlock, keyboard: boolean) => {
      layout.hover.expand(event.id, !keyboard);
      if (!keyboard) return;
      requestAnimationFrame(() =>
        layout.timelineRef.current
          ?.querySelector<HTMLButtonElement>('[data-expanded="true"] button')
          ?.focus(),
      );
    },
  };
}
export function CalendarSurface(props: SurfaceProps): ReactElement {
  const layout = useCalendarSurface(props);
  const scope = useId().replaceAll(":", "");
  const { range, dayCount, dailyWidth, expandedDayWidth } = surfaceDimensions(props, layout);
  const { view, density = "comfortable", status = "ready" } = props;
  const expandedDayGrow = useExpandedDayGrow({
    timelineRef: layout.timelineRef,
    view,
    preferredWidth: expandedDayWidth,
    dayCount,
  });
  const context = interaction(props, { layout, expandedDayWidth: expandedDayGrow.width });
  return (
    <CalendarInteraction value={context}>
      <div
        className="lz-calendar-viewport"
        role="region"
        aria-label={props.label ?? (view === "day" ? copyPt.dailySchedule : copyPt.weeklySchedule)}
        tabIndex={0}
        ref={layout.timelineRef}
        onPointerMove={layout.hover.onPointerMove}
        onPointerLeave={layout.hover.onPointerLeave}
        data-scroll-chaining={props.scrollChaining || undefined}
        data-calendar-layout={scope}
        data-view={view}
        data-density={density}
        data-width={props.widthBehavior ?? "scroll"}
        style={{ "--lz-calendar-day-count": dayCount } as CSSProperties}
      >
        <CalendarSurfaceStyles
          props={props}
          scope={scope}
          dailyWidth={dailyWidth}
          dayCount={dayCount}
          grow={expandedDayGrow.grow}
          days={calendarRangeDates(range)}
          blocks={layout.displayed}
        />

        <CalendarGrid<WeeklyBlock>
          view={view}
          range={range}
          density={density}
          loading={status === "loading"}
          events={status === "error" ? [] : layout.displayed}
          components={components}
          {...gridTimes(props)}
          {...gridBehavior(props, layout)}
        />
        {status === "error" && <CalendarSurfaceError props={props} />}
      </div>
    </CalendarInteraction>
  );
}

function preferredDayWidth({
  view,
  expanded,
  preferredWidth,
}: {
  view: SurfaceProps["view"];
  expanded: WeeklyBlock | undefined;
  preferredWidth: number | undefined;
}): number | null {
  if (
    view !== "week" ||
    !expanded ||
    !preferredWidth ||
    !Number.isFinite(preferredWidth) ||
    preferredWidth <= 0
  )
    return null;
  return ((preferredWidth + 2) * PERCENT) / weeklyLaneGeometry(expanded, expanded).width;
}

type SurfaceStyleProps = {
  props: SurfaceProps;
  scope: string;
  dailyWidth: number;
  dayCount: number;
  grow: number;
  days: string[];
  blocks: WeeklyBlock[];
};
function weeklyColumnWidths(
  { props, days, blocks }: Pick<SurfaceStyleProps, "props" | "days" | "blocks">,
  baseWidth: number,
): number[] {
  const laneWidth = props.minWeeklyLaneWidth;
  return props.view === "week" &&
    props.widthBehavior !== "fit" &&
    laneWidth &&
    Number.isFinite(laneWidth) &&
    laneWidth > 0
    ? days.map((day) =>
        Math.max(
          baseWidth,
          ...blocks
            .filter((block) => block.date === day)
            .map((block) => block.columns * (laneWidth + 2)),
        ),
      )
    : [];
}
function CalendarSurfaceStyles({
  props,
  scope,
  dailyWidth,
  dayCount,
  grow,
  days,
  blocks,
}: SurfaceStyleProps): ReactElement {
  const { view, density } = props;
  const baseWidth = density === "compact" ? COMPACT_DAY_WIDTH : COMFORTABLE_DAY_WIDTH;
  const widths = weeklyColumnWidths({ props, days, blocks }, baseWidth);
  const weekWidth = widths.reduce((sum, width) => sum + width, 0) || dayCount * baseWidth;
  const selector = `.lz-calendar-viewport[data-calendar-layout="${scope}"]`;
  return (
    <>
      {view === "day" && props.widthBehavior !== "fit" && (
        <style>{`[data-calendar-layout="${scope}"] > .lz-week-calendar { min-width: ${dailyWidth}px; }`}</style>
      )}
      {view === "week" &&
        props.widthBehavior !== "fit" &&
        (widths.length > 0 || dayCount !== DAYS_PER_WEEK) && (
          <style>{`
          ${selector}[data-view="week"][data-density] > .lz-week-calendar {
            min-width: ${TIME_AXIS_WIDTH + weekWidth}px;
          }
          ${widths
            .map(
              (width, index) => `
            ${selector} .rbc-header:nth-last-child(${dayCount - index}),
            ${selector} .rbc-day-slot:nth-last-child(${dayCount - index}) { min-width: ${width}px; }
          `,
            )
            .join("\n")}
        `}</style>
        )}
      {view === "week" && (
        <style>{`
            .lz-calendar-viewport[data-calendar-layout="${scope}"] .rbc-header,
            .lz-calendar-viewport[data-calendar-layout="${scope}"] .rbc-day-slot {
              max-width: none;
            }
            .lz-calendar-viewport[data-calendar-layout="${scope}"] .rbc-header.lz-calendar-expanded-day,
            .lz-calendar-viewport[data-calendar-layout="${scope}"] .rbc-day-slot.lz-calendar-expanded-day {
              flex-grow: ${grow};
            }
          `}</style>
      )}
    </>
  );
}
function CalendarSurfaceError({ props }: { props: SurfaceProps }): ReactElement {
  return (
    <div className="lz-calendar-state" role="alert">
      <p>{props.errorMessage ?? "Não foi possível carregar a agenda."}</p>
      {props.onRetry && (
        <Button type="button" variant="secondary" size="sm" onClick={props.onRetry}>
          <RefreshCw />
          {copyPt.tryAgain2}
        </Button>
      )}
    </div>
  );
}

function surfaceDimensions(
  props: SurfaceProps,
  layout: SurfaceLayout,
): {
  range: ReturnType<typeof getScheduleCalendarRange>;
  dayCount: number;
  dailyWidth: number;
  expandedDayWidth: number | null;
} {
  const range = getScheduleCalendarRange(props);
  const dayCount = calendarRangeDates(range).length;
  const dailyWidth =
    TIME_AXIS_WIDTH +
    Math.max(1, ...layout.displayed.map((block) => block.columns)) * EVENT_MIN_WIDTH;
  const { view } = props;
  const expanded = layout.displayed.find((block) => block.id === layout.activeId);
  const preferredWidth = props.expandedEventWidth;
  // Include neighboring lanes so the requested width belongs to the expanded card.
  const expandedDayWidth = expanded?.revealed
    ? expanded.columns * EVENT_MIN_WIDTH
    : preferredDayWidth({ view, expanded, preferredWidth });
  return { range, dayCount, dailyWidth, expandedDayWidth };
}
