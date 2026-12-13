import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import type { JSX as ReactJSX } from "react";
import { MapPin, Video } from "lucide-react";
import { Badge } from "@lazuli/ui";
import type { RouterOutputs } from "@lazuli/api";
import { TeacherLinkRow } from "./shared";
import {
  attendanceRate,
  formatGrade,
  formatRate,
  gradeTone,
  type MetricClass,
} from "./dashboard/model";
import { ratioTone } from "./kit/kit";
import styles from "./workspace.module.css";
import rows from "./directory.module.css";

type WorkspaceClass = RouterOutputs["teacherWorkspace"]["classes"][number];
const WEEKDAYS: Record<string, string> = {
  MONDAY: copyPt.mon,
  TUESDAY: copyPt.tue,
  WEDNESDAY: copyPt.wed,
  THURSDAY: copyPt.thu,
  FRIDAY: copyPt.fri,
  SATURDAY: copyPt.sat,
  SUNDAY: copyPt.sun,
};

/** Students, attendance and grade average of a current class, beside its schedule. */
export function ClassIndicators({ metric }: { metric: MetricClass }): ReactJSX.Element {
  const rate = attendanceRate(metric.attendance);
  return (
    <span className={rows.indicators}>
      <span className={rows.indicator}>
        {metric.studentCount} {metric.studentCount === 1 ? "aluno" : "alunos"}
      </span>
      <span className={rows.indicator} data-tone={ratioTone(rate)}>
        {copyPt.attendance} {formatRate(rate)}
      </span>
      <span className={rows.indicator} data-tone={gradeTone(metric.grades)}>
        {metric.grades === null
          ? copyPt.noGrades
          : formatMessage(copyPt.formatAverage2, formatGrade(metric.grades))}
      </span>
    </span>
  );
}

export function TeacherClassList({
  classes,
  metrics,
}: {
  classes: WorkspaceClass[];
  metrics?: Map<string, MetricClass>;
}): ReactJSX.Element {
  const semesters = [...new Set(classes.map((row) => row.semester.name))];
  return (
    <div className={styles.groups}>
      {semesters.map((semester) => {
        const rows = classes.filter((row) => row.semester.name === semester);
        return (
          <section key={semester} className={styles.group} aria-label={semester}>
            <header className={styles.groupHeader}>
              <h2>{semester}</h2>
              <span className={styles.count}>
                {rows.length} {rows.length === 1 ? "turma" : "turmas"}
              </span>
            </header>
            <ul className={styles.list}>
              {rows.map((row) => {
                const FormatIcon = row.format === "ONLINE" ? Video : MapPin;
                const metric = metrics?.get(row.id);
                return (
                  <li key={row.id}>
                    <TeacherLinkRow
                      href={`/professor/turmas/${row.id}`}
                      title={row.name}
                      trailing={!row.current && <Badge variant="neutral">{copyPt.history}</Badge>}
                    >
                      <div className={styles.classMeta}>
                        <span>{row.stage}</span>
                        <span>
                          <FormatIcon className="size-3" aria-hidden="true" />
                          {row.format === "ONLINE" ? copyPt.online : copyPt.inPerson}
                        </span>
                      </div>
                      <div className={styles.schedule}>
                        {row.schedule.map((slot, index) => (
                          <span key={index}>
                            {WEEKDAYS[slot.weekday] ?? slot.weekday} {slot.startTime}–{slot.endTime}
                          </span>
                        ))}
                      </div>
                      {metric && <ClassIndicators metric={metric} />}
                    </TeacherLinkRow>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
      {classes.length === 0 && <p className={styles.empty}>{copyPt.noGangsFound}</p>}
    </div>
  );
}
