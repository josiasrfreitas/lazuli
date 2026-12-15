"use client";
import { useState, type ReactElement } from "react";
import { ChevronDown, TriangleAlert } from "lucide-react";
import {
  Avatar,
  Badge,
  EmptyState,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableHeader,
  TableRow,
  TableSkeleton,
} from "@lazuli/ui";
import motion from "~/features/catalog-blocks/motion.module.css";
import { ClassIdentity, classAlerts, Reading } from "./class-item";
import { classPending } from "./attention";
import { decimal, percent, plural, schedule, classTitle, whole } from "./format";
import { ABSENCE_LIMIT, absenceOf, GRADE_CUT, type ClassRow, type Student } from "./model";
import { reasons, sorted, type Order, type Sorting } from "./students-model";
import styles from "./students.module.css";

export type Group = { row: ClassRow; students: Student[] };
const COLUMNS = 6;
const FIRST_DESCENDING: ReadonlySet<Order> = new Set(["faltas"]);

/**
 * Students in aligned columns. `grouped` puts each class as a line of the same table, with its own
 * averages under the same headings; `flat` is one list, for a single class or a search across all.
 */
export function StudentsTable({
  groups,
  layout,
  collapsed = false,
  loading = false,
}: {
  groups: Group[];
  layout: "grouped" | "flat";
  /** Grouped only: classes start closed, as a comparison of classes. */
  collapsed?: boolean;
  loading?: boolean;
}): ReactElement {
  const [sorting, setSorting] = useState<Sorting>({ order: "score", descending: false });
  const [toggled, setToggled] = useState<ReadonlySet<string>>(new Set());
  const sort = (order: Order): void =>
    setSorting((current) => ({
      order,
      descending: current.order === order ? !current.descending : FIRST_DESCENDING.has(order),
    }));
  const toggle = (id: string): void =>
    setToggled((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const showClass = layout === "flat" && groups.length > 1;
  return (
    <TableContainer className={`${styles.frame} ${motion.rows}`}>
      <Table aria-label="Alunos" aria-busy={loading} density="compact" className={styles.table}>
        <Columns {...{ sorting, sort }} />
        <TableBody>
          {loading && <TableSkeleton columns={COLUMNS} rows={10} numericColumns={[2, 3, 4, 5]} />}
          {!loading && groups.length === 0 && (
            <tr>
              <td colSpan={COLUMNS}>
                <EmptyState
                  title="Nenhum aluno encontrado"
                  description="Tente outro nome ou tire o filtro de acompanhamento."
                />
              </td>
            </tr>
          )}
          {!loading &&
            layout === "flat" &&
            sorted(
              groups.flatMap((group) => group.students),
              sorting,
            ).map((student) => (
              <StudentLine
                key={student.id}
                student={student}
                row={
                  showClass
                    ? groups.find((group) => group.row.id === student.classId)?.row
                    : undefined
                }
              />
            ))}
          {!loading &&
            layout === "grouped" &&
            groups.map((group) => {
              const open = toggled.has(group.row.id) === collapsed;
              return (
                <GroupLines
                  key={group.row.id}
                  group={group}
                  open={open}
                  sorting={sorting}
                  onToggle={() => toggle(group.row.id)}
                />
              );
            })}
        </TableBody>
      </Table>
    </TableContainer>
  );
}

function Columns({
  sorting,
  sort,
}: {
  sorting: Sorting;
  sort: (order: Order) => void;
}): ReactElement {
  const heading = (order: Order) => ({
    onSort: () => sort(order),
    ...(sorting.order === order
      ? { sortDirection: sorting.descending ? ("descending" as const) : ("ascending" as const) }
      : {}),
  });
  return (
    <TableHeader className={styles.head}>
      <TableRow interactive={false}>
        <TableHead className={styles.nameColumn} {...heading("nome")}>
          Aluno
        </TableHead>
        <TableHead>O que olhar</TableHead>
        <TableHead numeric className={styles.numberColumn} {...heading("score")}>
          Score
        </TableHead>
        <TableHead numeric className={styles.numberColumn} {...heading("media")}>
          Média
        </TableHead>
        <TableHead numeric className={styles.numberColumn} {...heading("faltas")}>
          Faltas
        </TableHead>
        <TableHead numeric className={styles.numberColumn}>
          Ocorrências
        </TableHead>
      </TableRow>
    </TableHeader>
  );
}

function GroupLines({
  group,
  open,
  sorting,
  onToggle,
}: {
  group: Group;
  open: boolean;
  sorting: Sorting;
  onToggle: () => void;
}): ReactElement {
  const { row, students } = group;
  const alerts = classAlerts(row);
  const { calls } = classPending(row);
  const occurrences = row.students.reduce((sum, student) => sum + student.openOccurrences, 0);
  return (
    <>
      <TableRow className={styles.group}>
        <TableCell>
          <button type="button" aria-expanded={open} onClick={onToggle}>
            <ChevronDown aria-hidden="true" className={styles.turn} />
            <ClassIdentity row={row} />
          </button>
        </TableCell>
        <TableCell>
          <span className={styles.groupFacts}>
            {plural(row.students.length, "aluno", "alunos")}
            {calls && (
              <span>
                <TriangleAlert aria-hidden="true" /> {calls}
              </span>
            )}
          </span>
        </TableCell>
        <TableCell numeric>
          <Reading label="Score médio" value={row.score} format={whole} alert={alerts.score} />
        </TableCell>
        <TableCell numeric>
          <Reading label="Média da turma" value={row.grade} format={decimal} alert={alerts.grade} />
        </TableCell>
        <TableCell numeric>
          <Reading label="Faltas" value={row.absence} format={percent} alert={alerts.absence} />
        </TableCell>
        <TableCell numeric>{occurrences > 0 ? occurrences : ""}</TableCell>
      </TableRow>
      {open &&
        sorted(students, sorting).map((student) => (
          <StudentLine key={student.id} student={student} />
        ))}
    </>
  );
}

const LEVEL_BADGES = {
  ATTENTION: { label: "Atenção", variant: "warning" },
  PRIORITY: { label: "Prioritário", variant: "destructive" },
} as const;

function StudentLine({
  student,
  row,
}: {
  student: Student;
  row?: ClassRow | undefined;
}): ReactElement {
  const absence = absenceOf(student);
  const badge =
    student.level === "ATTENTION" || student.level === "PRIORITY"
      ? LEVEL_BADGES[student.level]
      : undefined;
  return (
    <TableRow className={styles.student}>
      <TableCell>
        <span className={styles.person}>
          <Avatar name={student.name} size="sm" colorKey={student.id} />
          <a href={`#${student.id}`}>{student.name}</a>
          {row && <small title={schedule(row.slots)}>{classTitle(row)}</small>}
        </span>
      </TableCell>
      <TableCell className={styles.why} title={reasons(student).join(" · ")}>
        {reasons(student).join(" · ")}
      </TableCell>
      <TableCell numeric>
        <span className={styles.score}>
          {badge && <Badge variant={badge.variant}>{badge.label}</Badge>}
          {student.score ?? <span className={styles.none}>–</span>}
        </span>
      </TableCell>
      <TableCell numeric data-low={(student.grade ?? GRADE_CUT) < GRADE_CUT || undefined}>
        {student.grade === null ? <span className={styles.none}>–</span> : decimal(student.grade)}
      </TableCell>
      <TableCell numeric data-low={(absence ?? 0) > ABSENCE_LIMIT || undefined}>
        {absence === null ? <span className={styles.none}>–</span> : percent(absence)}
      </TableCell>
      <TableCell numeric>{student.openOccurrences > 0 ? student.openOccurrences : ""}</TableCell>
    </TableRow>
  );
}

/** Before any record the columns would be empty: names by class, and one line of explanation. */
export function StudentNames({ groups }: { groups: Group[] }): ReactElement {
  return (
    <div className={`${styles.names} ${motion.stagger}`}>
      {groups.map(({ row, students }) => (
        <section key={row.id} aria-label={`${classTitle(row)}, ${schedule(row.slots)}`}>
          <header>
            {groups.length > 1 && <ClassIdentity row={row} />}
            <span>{plural(row.students.length, "aluno", "alunos")}</span>
          </header>
          <ul>
            {sorted(students, { order: "nome", descending: false }).map((student) => (
              <li key={student.id}>
                <Avatar name={student.name} size="sm" colorKey={student.id} />
                <a href={`#${student.id}`}>{student.name}</a>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
