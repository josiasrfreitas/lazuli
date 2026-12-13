import copyPt from "../../i18n/pt";
import { useState, type ReactElement } from "react";
import { Button, Input } from "@lazuli/ui";
import { maskDateBR, parseDateBR } from "~/lib/masks";
import { Check, RefreshCw } from "lucide-react";
import type { OccurrenceFormModel } from "./occurrence-form-model";
import { dateLabel } from "./shared";
import styles from "./occurrence-form.module.css";

const LIST_PAGE_SIZE = 10;
const ISO_DATE_LENGTH = 10;
const ISO_TIME_START_INDEX = 11;
const ISO_MINUTE_END_INDEX = 16;
type Lesson = NonNullable<OccurrenceFormModel["sessions"]["data"]>[number];

export function OccurrenceLessonList({ model }: { model: OccurrenceFormModel }): ReactElement {
  const rows = model.sessions.data ?? [];
  return (
    <div className={styles.lessonList}>
      <div className={styles.lessonListHeading}>
        <div>
          <strong>{copyPt.recentLessons}</strong>
          <p>{copyPt.selectTheLessonWhereTheIncidentOccurred}</p>
        </div>
        {rows.length > 0 && (
          <span>
            {rows.length} {rows.length === 1 ? "aula" : "aulas"}
          </span>
        )}
      </div>
      <LessonListContent model={model} rows={rows} />
    </div>
  );
}

function LessonListContent({
  model,
  rows,
}: {
  model: OccurrenceFormModel;
  rows: Lesson[];
}): ReactElement {
  if (model.calendarBusy) return <p className={styles.lessonListState}>{copyPt.loadingLessons}</p>;
  if (model.sessions.isError)
    return (
      <div className={styles.lessonListState} role="alert">
        <p>{copyPt.unableToLoadLessons}</p>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          onClick={() => void model.sessions.refetch()}
        >
          <RefreshCw aria-hidden="true" /> {copyPt.tryAgain2}
        </Button>
      </div>
    );
  if (rows.length === 0)
    return <p className={styles.lessonListState}>{copyPt.noLessonsAvailableForThisStudent}</p>;
  return <LessonChoices model={model} rows={rows} />;
}

function LessonChoices({
  model,
  rows,
}: {
  model: OccurrenceFormModel;
  rows: Lesson[];
}): ReactElement {
  const [visible, setVisible] = useState(LIST_PAGE_SIZE);
  const [jump, setJump] = useState("");
  // A typed date jumps the list to the lessons on or before that day.
  const until = parseDateBR(jump);
  const shown = until
    ? rows.filter((row) => row.date.toISOString().slice(0, ISO_DATE_LENGTH) <= until)
    : rows;
  return (
    <div className={styles.lessonListScroll}>
      <label className={styles.lessonJump}>
        <span>{copyPt.goToDate}</span>
        <Input
          inputMode="numeric"
          autoComplete="off"
          placeholder={copyPt.ddMmYyyyLabel}
          value={jump}
          onChange={(event) => {
            setJump(maskDateBR(event.target.value));
            setVisible(LIST_PAGE_SIZE);
          }}
        />
      </label>
      <div className={styles.lessonChoices} role="group" aria-label={copyPt.recentStudentLessons}>
        {shown.slice(0, visible).map((row) => (
          <LessonChoice key={row.id} model={model} row={row} />
        ))}
        {shown.length === 0 && (
          <p className={styles.lessonListState}>{copyPt.noLessonsUntilThisDate}</p>
        )}
      </div>
      {visible < shown.length && (
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={() => setVisible((count) => count + LIST_PAGE_SIZE)}
        >
          {copyPt.showMoreLessons}
        </Button>
      )}
    </div>
  );
}

function LessonChoice({ model, row }: { model: OccurrenceFormModel; row: Lesson }): ReactElement {
  const selected = model.values.classSessionId === row.id;
  const start = row.startTime.toISOString().slice(ISO_TIME_START_INDEX, ISO_MINUTE_END_INDEX);
  const end = row.endTime.toISOString().slice(ISO_TIME_START_INDEX, ISO_MINUTE_END_INDEX);
  return (
    <button
      type="button"
      className={styles.lessonChoice}
      aria-pressed={selected}
      disabled={model.save.isPending}
      onClick={() => model.change("classSessionId", row.id)}
    >
      <span className={styles.lessonChoiceDate}>
        {dateLabel(row.date)}{" "}
        <span>
          {start}–{end}
        </span>
      </span>
      <span className={styles.lessonChoiceMain}>
        <strong>{row.className}</strong>
        {selected && <Check aria-hidden="true" />}
      </span>
      <span className={styles.lessonChoiceMeta}>
        {row.scheduleType === "PERSONALIZED" ? "PPT" : (row.stageName ?? copyPt.regular)}
        {" · "}
        {row.format === "ONLINE" ? copyPt.online : copyPt.inPerson}
      </span>
    </button>
  );
}
