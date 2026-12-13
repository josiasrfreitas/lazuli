import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import type { ReactElement } from "react";
import { CalendarDays, Check, Clock3 } from "lucide-react";
import type { RouterOutputs } from "@lazuli/api";
import { Badge } from "@lazuli/ui";
import type { Planning } from "./shared";
import { dateLabel } from "./shared";
import { semesterOutlook } from "./outlook-model";
import styles from "./adjustments.module.css";

export const MINUTES_PER_HOUR = 60;
export type ExtraPreview = RouterOutputs["planning"]["previewExtra"];
export const encounterLabel = (count: number): string =>
  `${count} ${count === 1 ? "encontro" : "encontros"}`;
export const hourLabel = (minutes: number): string =>
  `${new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 }).format(minutes / MINUTES_PER_HOUR)}h`;
export function CompactExtraCapacity({
  preview,
  loading,
  error,
}: {
  preview: ExtraPreview | null;
  loading: boolean;
  error: string | null;
}): ReactElement {
  const message = compactMessage({ preview, loading, error });
  return (
    <div
      className={styles.compactCapacity}
      role="status"
      aria-live="polite"
      aria-atomic="true"
      data-covered={Boolean(preview && !preview.uncertain && preview.margin >= 0) || undefined}
    >
      {preview && !loading && (
        <strong>
          +{hourLabel(preview.addedMinutes)} · {encounterLabel(preview.dates.length)}
        </strong>
      )}
      <span>{message}</span>
    </div>
  );
}
function compactMessage({
  preview,
  loading,
  error,
}: {
  preview: ExtraPreview | null;
  loading: boolean;
  error: string | null;
}): string {
  if (loading) return copyPt.checkingSchedules;
  if (error) return copyPt.reviewSelectedTimes;
  if (preview === null) return copyPt.selectTheDaysToCalculateTheHours;
  if (preview.uncertain) return copyPt.balanceOfContentToConfirm;
  return capacityBalance(preview.margin);
}

function capacityBalance(balance: number): string {
  if (balance < 0) return formatMessage(copyPt.formatStillNeeded, hourLabel(-balance));
  if (balance === 0) return copyPt.accomodatedContentNoSlack;
  return formatMessage(copyPt.formatToSpareBeforeCompletion, hourLabel(balance));
}
export function ExtraCapacity({
  data,
  preview,
  loading,
  error,
  ready,
}: {
  data: Planning;
  preview: ExtraPreview | null;
  loading: boolean;
  error: string | null;
  ready: boolean;
}): ReactElement {
  const capacity = extraCapacitySummary(data, preview);
  const { remaining, available, deficit, known, max } = capacity;
  return (
    <aside
      className={styles.capacity}
      aria-label={copyPt.impactOfSelectionOnClassHours}
      aria-busy={loading}
    >
      <header>
        <Clock3 size={18} aria-hidden="true" />
        <h3>{copyPt.howsTheClass}</h3>
      </header>
      <div className={styles.capacityBaseline}>
        <div>
          <span>{copyPt.remainingContent}</span>
          <strong>{known ? hourLabel(remaining) : copyPt.toConfirm}</strong>
        </div>
        <div>
          <span>{copyPt.lessonsAlreadyAvailable}</span>
          <strong>{hourLabel(available)}</strong>
        </div>
      </div>
      {known && (
        <div className={styles.capacityTrack}>
          <span>{copyPt.beforeSelection}</span>
          <progress max={max} value={available} aria-label={copyPt.lessonHoursAlreadyAvailable} />
          <p>
            {deficit > 0
              ? formatMessage(copyPt.formatAnotherIsNeededToCoverTheMaterial, hourLabel(deficit))
              : formatMessage(copyPt.formatThereIsToSpare, hourLabel(available - remaining))}
          </p>
        </div>
      )}
      <CapacitySelection state={{ loading, error, ready, preview }} capacity={capacity} />
    </aside>
  );
}

type CapacitySummary = {
  available: number;
  added: number;
  balance: number;
  known: boolean;
  max: number;
};
function extraCapacitySummary(
  data: Planning,
  preview: ExtraPreview | null,
): CapacitySummary & { remaining: number; deficit: number } {
  const outlook = semesterOutlook(data);
  const remaining = preview?.remainingMinutes ?? outlook.remainingMinutes;
  const available = preview?.availableMinutes ?? outlook.availableMinutes;
  const added = preview?.addedMinutes ?? 0;
  const deficit = Math.max(0, remaining - available);
  const balance = available + added - remaining;
  const known = !(preview?.uncertain ?? outlook.status === "unknown");
  const max = Math.max(remaining, available + added, 1);
  return { remaining, available, added, deficit, balance, known, max };
}
type SelectionState = {
  loading: boolean;
  error: string | null;
  ready: boolean;
  preview: ExtraPreview | null;
};

function CapacitySelection({
  state,
  capacity,
}: {
  state: SelectionState;
  capacity: CapacitySummary;
}): ReactElement {
  return (
    <div className={styles.selectionResult} aria-live="polite" aria-atomic="true">
      <SelectionDetails state={state} capacity={capacity} />
    </div>
  );
}

function SelectionDetails({
  state,
  capacity,
}: {
  state: SelectionState;
  capacity: CapacitySummary;
}): ReactElement {
  const { loading, error, preview, ready } = state;
  if (loading) return <p>{copyPt.calculatingMeetingsAndCheckingSchedules}</p>;
  if (error)
    return (
      <p role="alert" className={styles.error}>
        {error}
      </p>
    );
  if (preview) return <CapacityProjection preview={preview} capacity={capacity} />;
  return (
    <>
      <p>
        {ready
          ? copyPt.checkTheDatesAndTimesToCalculateTheDates
          : copyPt.chooseTeacherDaysIntervalSeeHowMuchSelectionCovers}
      </p>
      <p>{copyPt.toUseDifferentTimesEachDayHaveAlreadyScheduled}</p>
    </>
  );
}

function CapacityProjection({
  preview,
  capacity,
}: {
  preview: ExtraPreview;
  capacity: CapacitySummary;
}): ReactElement {
  const { added, available, balance, known, max } = capacity;
  return (
    <>
      <div className={styles.capacityHeading}>
        <strong>
          +{hourLabel(added)} {copyPt.inThisSelection}
        </strong>
        <Badge variant={balance >= 0 && known ? "success" : "info"}>
          {encounterLabel(preview.dates.length)}
        </Badge>
      </div>
      <p>
        {dateLabel(preview.dates[0])} {copyPt.toLabel} {dateLabel(preview.dates.at(-1))}
      </p>
      {known && (
        <div className={styles.capacityTrack} data-covered={balance >= 0 || undefined}>
          <progress
            max={max}
            value={available + added}
            aria-label={copyPt.hoursAvailableWithSelectedLessons}
          />
          <strong>{capacityBalance(balance)}</strong>
        </div>
      )}
      {!known && <p>{copyPt.hoursEnterCalendarConfirmPendingRecordsCalculateBalanceContent}</p>}
      <p className={styles.selectionDetail}>
        <CalendarDays size={15} aria-hidden="true" />
        {hourLabel(available + added)} {copyPt.availableWithThisSelection}
      </p>
      {preview.outside > 0 && (
        <p>
          {encounterLabel(preview.outside)} {copyPt.onVacationOrOutsideSchoolPeriodDatesNextStep}
        </p>
      )}
      {preview.skipped.length > 0 && (
        <p>
          {preview.skipped.length === 1
            ? copyPt.value1ClosingDateWasDeleted
            : formatMessage(copyPt.formatClosingDatesWereDeleted, preview.skipped.length)}
        </p>
      )}
      <span className={styles.selectionDetail}>
        <Check size={15} aria-hidden="true" />
        {copyPt.hoursConferredForTeachersAndStudents}
      </span>
    </>
  );
}
