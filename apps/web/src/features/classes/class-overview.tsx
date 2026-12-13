import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import type { ReactElement, ReactNode } from "react";
import {
  CalendarDays,
  CalendarRange,
  GraduationCap,
  MapPin,
  Monitor,
  Pencil,
  BookOpen,
} from "lucide-react";
import { Badge, Button, DetailHeader } from "@lazuli/ui";
import type { RouterOutputs } from "@lazuli/api";
import {
  classOccupancyIndicator,
  formatFormat,
  formatScheduleType,
  formatClassSchedule,
} from "./labels";
import { ClassTeacher } from "./class-teacher";
import { ClassGradeAverage } from "./class-grade-average";
import { ClassRosterAverages } from "./class-roster-averages";
import { ClassPending } from "./class-pending";
import { RosterSection } from "./roster-section";
import { ClassStageProgress, type ClassProgressQuery } from "./class-stage-progress";
import styles from "./class-page.module.css";

const PERCENT_SCALE = 100;
type Detail = RouterOutputs["classes"]["byId"];

export function ClassIdentityHeader({
  detail,
  onAssign,
  navigation,
}: {
  detail: Detail;
  onAssign: () => void;
  navigation: ReactNode;
}): ReactElement {
  return (
    <DetailHeader
      size="sm"
      title={detail.sharedStage?.name ?? formatScheduleType(detail.scheduleType)}
      metadata={
        <div className={styles.identityFacts}>
          {detail.status === "ARCHIVED" && <Badge>{copyPt.archivedFeminine}</Badge>}
          <div className={styles.identityTeacher}>
            {detail.currentTeacher && <GraduationCap aria-hidden="true" />}
            <span className="sr-only">{copyPt.responsibleTeacherLabel}</span>
            <ClassTeacher detail={detail} onAssign={onAssign} />
          </div>
          <ClassIdentityFacts detail={detail} />
        </div>
      }
      actions={navigation}
    />
  );
}

function ClassIdentityFacts({ detail }: { detail: Detail }): ReactElement {
  return (
    <>
      <span title={copyPt.format}>
        {detail.format === "ONLINE" ? (
          <Monitor aria-hidden="true" />
        ) : (
          <MapPin aria-hidden="true" />
        )}
        <span className="sr-only">{copyPt.formatLabel} </span>
        {formatFormat(detail.format)}
      </span>
      <span title={copyPt.semester}>
        <CalendarRange aria-hidden="true" />
        <span className="sr-only">{copyPt.semesterLabel} </span>
        {detail.semester.name}
      </span>
    </>
  );
}

export function ClassOverview({
  detail,
  editCapacity,
  progress,
  onAssign,
  onReviewLessons,
}: {
  detail: Detail;
  editCapacity: () => void;
  progress: ClassProgressQuery;
  onAssign: () => void;
  onReviewLessons: (lessonId?: string) => void;
}): ReactElement {
  const personalized = detail.scheduleType === "PERSONALIZED";
  return (
    <div className={styles.dashboard}>
      <section className={styles.information} aria-labelledby="class-information">
        <h2 id="class-information" className={styles.panelTitle}>
          {copyPt.informationPlural}
          <span className="sr-only sm:not-sr-only"> {copyPt.class2}</span>
        </h2>
        <div className={styles.schedule}>
          <h3 className="flex items-center gap-2 text-caption text-muted-foreground">
            <CalendarDays aria-hidden="true" className="size-4" /> {copyPt.timetables}
          </h3>
          <p className={styles.scheduleValue}>
            {formatClassSchedule(detail.scheduleSlots) || copyPt.noTimeRegister}
          </p>
        </div>
        <div className={styles.facts}>
          <ClassBooks detail={detail} />
          <ClassStageProgress query={progress} personalized={personalized} />
        </div>
      </section>
      <ClassOccupancy detail={detail} editCapacity={editCapacity} />
      <ClassPending
        classId={detail.id}
        progress={progress}
        needsTeacher={detail.status === "ACTIVE" && !detail.currentTeacher}
        onAssign={onAssign}
        onReviewLessons={onReviewLessons}
      />
      <RosterSection classId={detail.id} showStage={personalized} />
    </div>
  );
}

function ClassBooks({ detail }: { detail: Detail }): ReactElement {
  const personalized = detail.scheduleType === "PERSONALIZED";
  const current = detail.books?.current;
  const next = detail.books?.next;
  return (
    <section className={styles.occupancy} aria-label={copyPt.classBooks}>
      <h3 className="flex items-center gap-2 text-caption text-muted-foreground">
        <BookOpen aria-hidden="true" className="size-4" /> {copyPt.currentBook}
      </h3>
      <p className={styles.bookValue}>
        {personalized ? copyPt.perStudent : (current?.name ?? copyPt.notDefined)}
      </p>
      {personalized ? (
        <p className="text-caption text-muted-foreground">{copyPt.individualBooksAndAdvances}</p>
      ) : (
        <NextClassBook next={next} hasCurrent={Boolean(current)} />
      )}
    </section>
  );
}

function NextClassBook({
  next,
  hasCurrent,
}: {
  next: NonNullable<Detail["books"]>["next"] | undefined;
  hasCurrent: boolean;
}): ReactElement {
  if (next)
    return (
      <p className={styles.nextBook} title={copyPt.nextBookByCourseSequence}>
        <span>{copyPt.next2}</span> <strong>{next.name}</strong>
      </p>
    );
  return (
    <p className="text-caption text-muted-foreground">
      {hasCurrent ? copyPt.endOfTrail : copyPt.nextToSet}
    </p>
  );
}

function ClassOccupancy({
  detail,
  editCapacity,
}: {
  detail: Detail;
  editCapacity: () => void;
}): ReactElement {
  const indicator = classOccupancyIndicator(detail.occupancy, detail.capacity);
  const percentage = Math.round((detail.occupancy / detail.capacity) * PERCENT_SCALE);
  return (
    <section className={styles.metrics} aria-labelledby="class-occupancy">
      <header className={styles.metricHeading}>
        <h2 id="class-occupancy" className={styles.panelTitle}>
          {copyPt.occupancy}
          <span className="sr-only sm:not-sr-only"> {copyPt.class2}</span>
        </h2>
        {detail.scheduleType !== "VIP" && (
          <Button
            variant="link"
            size="sm"
            onClick={editCapacity}
            aria-label={copyPt.editMaximumCapacity}
          >
            <Pencil aria-hidden="true" />{" "}
            <span className="hidden sm:inline">{copyPt.editCapacity}</span>
          </Button>
        )}
      </header>
      <div className={styles.capacitySummary}>
        <strong>
          {percentage}
          <span>%</span>
        </strong>
        <div>
          <p>
            {detail.occupancy} {copyPt.of} {detail.capacity} {copyPt.occupiedSpaces}
          </p>
          {detail.scheduledEntries > 0 && (
            <p>
              {detail.scheduledEntries}{" "}
              {detail.scheduledEntries === 1 ? copyPt.scheduledEntry2 : copyPt.scheduledEntries}
            </p>
          )}
          {indicator.variant !== "success" && (
            <Badge variant={indicator.variant}>{indicator.label}</Badge>
          )}
        </div>
      </div>
      <meter
        aria-label={copyPt.occupationOfVacancies}
        min={0}
        max={detail.capacity}
        value={Math.min(detail.occupancy, detail.capacity)}
        aria-valuetext={formatMessage(
          copyPt.formatOfSeatsFilled,
          detail.occupancy,
          detail.capacity,
        )}
        className={styles.capacityMeter}
      />
      <div className={styles.metricFacts}>
        <ClassGradeAverage classId={detail.id} />
        <ClassRosterAverages classId={detail.id} />
      </div>
    </section>
  );
}
