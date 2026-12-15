"use client";
import { useState, type ReactElement, type ReactNode } from "react";
import Link from "next/link";
import { ChevronDown, TriangleAlert } from "lucide-react";
import { Badge, EmptyState, TableCell, TableRow } from "@lazuli/ui";
import { StudentAvatar } from "~/components/student-avatar";
import { PASS } from "~/features/assessments/shared";
import copyPt from "../../../i18n/pt";
import { ABSENCE_LIMIT, classAlerts, unconfirmedText } from "./class-model";
import {
  classHref,
  className,
  decimal,
  percent,
  scheduleText,
  studentCount,
  whole,
  type TeacherRecord,
} from "./format";
import { unconfirmedOf } from "./indicators";
import { ClassIdentity, Reading } from "./reading";
import {
  reasonsToLook,
  sortedStudents,
  unaccompaniedByStudent,
  type RecordStudent,
  type Sorting,
  type StudentGroup,
  type StudentOrder,
} from "./student-model";
import { StudentsFrame } from "./students-frame";
import styles from "./students-table.module.css";

const COLUMNS = 6;
/** The first click on these shows who has the most. */
const MOST_FIRST: ReadonlySet<StudentOrder> = new Set(["absence", "pending"]);

/** Aligned columns: a class is a line of the same table, with its averages under the headings. */
export function StudentsTable({
  data,
  groups,
  single,
  back,
}: {
  data: TeacherRecord;
  groups: StudentGroup[];
  /** One list across the classes, each student saying which class. */
  single: boolean;
  back: string;
}): ReactElement {
  const [sorting, setSorting] = useState<Sorting>({ order: "score", descending: false });
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());
  const loose = unaccompaniedByStudent(data);
  const toggle = (id: string): void =>
    setClosed((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const line = (student: RecordStudent, classes?: ReactNode): ReactElement => (
    <StudentLine
      key={student.id}
      student={student}
      reasons={reasonsToLook(student, loose.get(student.id) ?? 0)}
      classes={classes}
    />
  );
  return (
    <StudentsFrame
      single={single && data.classes.length > 1}
      sorting={sorting}
      onSort={(order) => setSorting(nextSorting(sorting, order))}
    >
      {groups.length === 0 && <NoMatch />}
      {single &&
        sortedStudents(onlyOnce(groups), sorting).map((student) =>
          line(student, data.classes.length > 1 && classesOf(student, groups)),
        )}
      {!single &&
        groups.map((group) => (
          <GroupLines
            key={group.row.id}
            group={group}
            open={!closed.has(group.row.id)}
            back={back}
            onToggle={() => toggle(group.row.id)}
          >
            {sortedStudents(group.students, sorting).map((student) => line(student))}
          </GroupLines>
        ))}
    </StudentsFrame>
  );
}

function nextSorting(current: Sorting, order: StudentOrder): Sorting {
  return {
    order,
    descending: current.order === order ? !current.descending : MOST_FIRST.has(order),
  };
}

/** A student in two classes is one line of the single list. */
function onlyOnce(groups: StudentGroup[]): RecordStudent[] {
  return [
    ...new Map(
      groups.flatMap(({ students }) => students.map((row) => [row.id, row] as const)),
    ).values(),
  ];
}

function classesOf(student: RecordStudent, groups: StudentGroup[]): ReactElement {
  const rows = groups
    .filter(({ students }) => students.includes(student))
    .map((group) => group.row);
  return (
    <small title={rows.map((row) => scheduleText(row.schedule)).join("; ")}>
      {rows.map((row) => className(row)).join(", ")}
    </small>
  );
}

function NoMatch(): ReactElement {
  return (
    <tr>
      <td colSpan={COLUMNS}>
        <EmptyState title={copyPt.noStudentFound} description={copyPt.noStudentWithTheseChoices} />
      </td>
    </tr>
  );
}

function GroupLines({
  group: { row, students },
  open,
  back,
  onToggle,
  children,
}: {
  group: StudentGroup;
  open: boolean;
  back: string;
  onToggle: () => void;
  children: ReactNode;
}): ReactElement {
  const alerts = classAlerts(row);
  const unconfirmed = unconfirmedOf(row);
  const pending = students.reduce((sum, student) => sum + student.pending, 0);
  return (
    <>
      <TableRow data-line="class" interactive={false}>
        <TableCell>
          <button type="button" aria-expanded={open} onClick={onToggle}>
            <ChevronDown aria-hidden="true" />
            <ClassIdentity row={row} />
          </button>
        </TableCell>
        <TableCell>
          <span className={styles.groupFacts}>
            {studentCount(row.studentCount)}
            <Link href={classHref(row.id, { voltar: back })}>{copyPt.openClass}</Link>
            {unconfirmed > 0 && (
              <span>
                <TriangleAlert aria-hidden="true" /> {unconfirmedText(unconfirmed)}
              </span>
            )}
          </span>
        </TableCell>
        <TableCell numeric>
          <Reading
            label={copyPt.averageScore}
            value={row.score}
            format={whole}
            alert={alerts.score}
          />
        </TableCell>
        <TableCell numeric>
          <Reading
            label={copyPt.averageClass}
            value={row.grades}
            format={decimal}
            alert={alerts.grades}
          />
        </TableCell>
        <TableCell numeric>
          <Reading
            label={copyPt.absences}
            value={row.attendance.percent}
            format={percent}
            alert={alerts.absence}
          />
        </TableCell>
        <TableCell numeric>{pending > 0 && pending}</TableCell>
      </TableRow>
      {open && children}
    </>
  );
}

function StudentLine({
  student,
  reasons,
  classes,
}: {
  student: RecordStudent;
  reasons: string[];
  classes?: ReactNode;
}): ReactElement {
  const { id, name, level, score, grades, attendance, pending } = student;
  const reason = reasons.join(" · ");
  return (
    <TableRow data-line="student">
      <TableCell>
        <span className={styles.person}>
          <StudentAvatar name={name} size="sm" colorKey={id} />
          <Link href={`/alunos/${id}?secao=pedagogico`}>{name}</Link>
          {classes}
        </span>
      </TableCell>
      <TableCell>
        <span className={styles.why} title={reason || undefined}>
          {reason}
        </span>
      </TableCell>
      <TableCell numeric>
        <span className={styles.score}>
          {level === "PRIORITY" && <Badge variant="destructive">{copyPt.priorityOfTeacher}</Badge>}
          {level === "ATTENTION" && <Badge variant="warning">{copyPt.attention}</Badge>}
          <Measured value={score} format={whole} />
        </span>
      </TableCell>
      <TableCell numeric data-low={(grades !== null && grades < PASS) || undefined}>
        <Measured value={grades} format={decimal} />
      </TableCell>
      <TableCell numeric data-low={(attendance.percent ?? 0) > ABSENCE_LIMIT || undefined}>
        <Measured value={attendance.percent} format={percent} />
      </TableCell>
      <TableCell numeric>{pending > 0 && pending}</TableCell>
    </TableRow>
  );
}

/** A dash in the column, the words for who listens. */
function Measured({
  value,
  format,
}: {
  value: number | null;
  format: (value: number) => string;
}): ReactNode {
  if (value !== null) return format(value);
  return (
    <span className={styles.none}>
      <span aria-hidden="true">–</span>
      <span className="sr-only">{copyPt.indicatorWithoutData}</span>
    </span>
  );
}
