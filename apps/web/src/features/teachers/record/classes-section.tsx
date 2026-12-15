"use client";
import { useId, type ReactElement } from "react";
import dynamic from "next/dynamic";
import { parseAsBoolean, parseAsStringLiteral, useQueryState, useQueryStates } from "nuqs";
import { formatClassScheduleType } from "@lazuli/domain";
import {
  Button,
  EmptyState,
  SegmentedControl,
  SegmentedControlItem,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@lazuli/ui";
import { cn } from "@lazuli/ui/lib/utils";
import motion from "~/features/catalog-blocks/motion.module.css";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { ClassHistory } from "./class-history";
import { ClassList, ClassListLoading } from "./class-item";
import {
  CLASS_ORDER_IDS,
  CLASS_ORDERS,
  CLASS_TYPES,
  classViews,
  filterClasses,
  firstNumbersText,
  hasNumbers,
  orderClasses,
  type ClassFilters,
  type ClassOrder,
  type ClassView,
} from "./class-model";
import type { TeacherRecord } from "./format";
import { PanelError } from "./panel";
import { useTeacherMetrics, useTeacherNextLessons } from "./queries";
import styles from "./page.module.css";

const TeacherWeek = dynamic(() => import("./teacher-week").then((module) => module.TeacherWeek));
export const CLASS_VIEWS = ["turmas", "agenda"] as const;
const FEW_CLASSES = 2;

type Choices = ReturnType<typeof useClassChoices>;
function useClassChoices(): {
  order: ClassOrder;
  filters: ClassFilters;
  setOrder: (order: ClassOrder) => void;
  setFilters: (filters: ClassFilters) => void;
} {
  const [order, setOrder] = useQueryState(
    "ordem-turmas",
    parseAsStringLiteral(CLASS_ORDER_IDS).withDefault("next"),
  );
  const [filters, setFilters] = useQueryStates({
    "tipo-turmas": parseAsStringLiteral(CLASS_TYPES),
    "atencao-turmas": parseAsBoolean.withDefault(false),
  });
  return {
    order,
    filters: { type: filters["tipo-turmas"], attention: filters["atencao-turmas"] },
    setOrder: (next) => void setOrder(next),
    setFilters: ({ type, attention }) =>
      void setFilters({ "tipo-turmas": type, "atencao-turmas": attention || null }),
  };
}

/** The classes as an aligned list, or as the dated week. */
export function ClassesSection({ id, back }: { id: string; back: string }): ReactElement {
  const [view, setView] = useQueryState(
    "visao-turmas",
    parseAsStringLiteral(CLASS_VIEWS).withDefault("turmas"),
  );
  const metrics = useTeacherMetrics(id);
  const lessons = useTeacherNextLessons(id);
  const choices = useClassChoices();
  const views = metrics.data && classViews(metrics.data, lessons.data);
  const shown = views && filterClasses(views, choices.filters);
  const panel = useId();
  return (
    <div className={view === "agenda" ? styles.fill : styles.section}>
      <div className={styles.toolbar}>
        <SegmentedControl
          size="sm"
          aria-label={copyPt.viewClassesAs}
          value={view}
          onValueChange={(value) => {
            const next = CLASS_VIEWS.find((item) => item === value);
            if (next) void setView(next);
          }}
        >
          <SegmentedControlItem value="turmas" aria-controls={panel}>
            {copyPt.listView}
          </SegmentedControlItem>
          <SegmentedControlItem value="agenda" aria-controls={panel}>
            {copyPt.week}
          </SegmentedControlItem>
        </SegmentedControl>
        <span className={styles.count} aria-live="polite">
          {views && shown && countText(view === "agenda" ? views : shown, views.length)}
        </span>
        {view === "turmas" && views && <ClassChoices views={views} choices={choices} />}
      </div>
      {view === "agenda" ? (
        <TeacherWeek id={id} back={back} record={metrics.data} />
      ) : (
        <div id={panel} className={styles.section}>
          {metrics.isError && !metrics.data && (
            <PanelError
              message={copyPt.unableToLoadTheClasses}
              retry={() => void metrics.refetch()}
            />
          )}
          {/* Wait for the dates too: the default order depends on them. */}
          {(metrics.isPending || (metrics.data && lessons.isPending)) && <ClassListLoading />}
          {metrics.data && shown && !lessons.isPending && (
            <ClassResults record={metrics.data} views={shown} choices={choices} back={back} />
          )}
          {!metrics.isPending && (
            <ClassHistory id={id} back={back} startOpen={!metrics.data?.classes.length} />
          )}
        </div>
      )}
    </div>
  );
}

function countText(shown: ClassView[], total: number): string {
  if (shown.length < total) return formatMessage(copyPt.formatOf3, shown.length, total);
  return formatMessage(total === 1 ? copyPt.formatClassCount : copyPt.formatClasses, total);
}

function ClassResults({
  record,
  views,
  choices,
  back,
}: {
  record: TeacherRecord;
  views: ClassView[];
  choices: Choices;
  back: string;
}): ReactElement {
  if (record.classes.length === 0)
    return (
      <EmptyState title={copyPt.noCurrentClass2} description={copyPt.classesAppearWhenAssigned} />
    );
  if (views.length === 0)
    return (
      <EmptyState
        title={copyPt.noClassWithTheseFilters}
        description={copyPt.tryAnotherTypeClassOrRemoveAttentionFilter}
        action={
          <Button
            variant="secondary"
            size="sm"
            onClick={() => choices.setFilters({ type: null, attention: false })}
          >
            {copyPt.clearFilters}
          </Button>
        }
      />
    );
  return (
    <>
      <ClassList views={orderClasses(views, choices.order)} back={back} />
      {!record.classes.some((row) => hasNumbers(row)) && (
        <p className={cn(styles.notice, motion.enter)}>{firstNumbersText(record)}</p>
      )}
    </>
  );
}

const ALL = "all";
const ATTENTION = "attention";

/** Only the choices that can change this list: two classes need neither order nor filter. */
function ClassChoices({
  views,
  choices,
}: {
  views: ClassView[];
  choices: Choices;
}): ReactElement | null {
  const { order, filters } = choices;
  const types = CLASS_TYPES.filter((type) => views.some(({ row }) => row.scheduleType === type));
  const narrowed = filters.type !== null || filters.attention;
  if (views.length <= FEW_CLASSES && !narrowed) return null;
  const options = {
    [ALL]: copyPt.allClasses,
    ...Object.fromEntries(types.map((type) => [type, formatClassScheduleType(type)])),
    [ATTENTION]: copyPt.withStudentToFollowUp,
  };
  return (
    <>
      <Choice
        label={copyPt.show}
        name={copyPt.filterClasses}
        options={options}
        value={filters.type ?? (filters.attention ? ATTENTION : ALL)}
        onChange={(value) =>
          choices.setFilters({
            type: types.find((type) => type === value) ?? null,
            attention: value === ATTENTION,
          })
        }
      />
      <Choice
        label={copyPt.sortBy}
        name={copyPt.sortClasses}
        options={CLASS_ORDERS}
        value={order}
        onChange={(value) => {
          const next = CLASS_ORDER_IDS.find((item) => item === value);
          if (next) choices.setOrder(next);
        }}
      />
    </>
  );
}

function Choice({
  label,
  name,
  options,
  value,
  onChange,
}: {
  label: string;
  name: string;
  options: Readonly<Record<string, string>>;
  value: string;
  onChange: (value: string) => void;
}): ReactElement {
  return (
    <div className={styles.choice}>
      <span aria-hidden="true">{label}</span>
      <Select items={options} value={value} onValueChange={(next) => next && onChange(next)}>
        <SelectTrigger size="sm" aria-label={name}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {Object.entries(options).map(([id, text]) => (
            <SelectItem key={id} value={id}>
              {text}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
