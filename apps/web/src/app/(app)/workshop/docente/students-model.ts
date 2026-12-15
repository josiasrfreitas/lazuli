import { decimal, plural } from "./format";
import {
  ABSENCE_LIMIT,
  absenceOf,
  GRADE_CUT,
  needsCare,
  type ClassRow,
  type Student,
} from "./model";

export const ORDERS = ["nome", "score", "media", "faltas"] as const;
export type Order = (typeof ORDERS)[number];
export type Sorting = { order: Order; descending: boolean };

/** Why this student deserves a look, in words; empty when nothing stands out. */
export function reasons(student: Student): string[] {
  const found: string[] = [];
  const absence = absenceOf(student);
  if (absence !== null && absence > ABSENCE_LIMIT)
    found.push(`Faltou ${student.absent} de ${plural(student.held, "aula", "aulas")}`);
  if (student.grade !== null && student.grade < GRADE_CUT)
    found.push(`Média ${decimal(student.grade)}, corte ${GRADE_CUT}`);
  if (student.unattended > 0)
    found.push(`${plural(student.unattended, "ocorrência", "ocorrências")} sem intervenção`);
  if (found.length === 0 && needsCare(student)) found.push("Score abaixo de 80");
  return found;
}

const normalized = (value: string): string =>
  value
    .normalize("NFD")
    .replaceAll(/\p{Diacritic}/gu, "")
    .toLocaleLowerCase("pt-BR");

export function matching(
  students: Student[],
  { search, care }: { search: string; care: boolean },
): Student[] {
  const term = normalized(search.trim());
  return students.filter(
    (student) => normalized(student.name).includes(term) && (!care || needsCare(student)),
  );
}

/** Missing evidence always follows measured values, as in the class order of the real page. */
export function sorted(students: Student[], { order, descending }: Sorting): Student[] {
  const value = (student: Student): number | null => {
    if (order === "score") return student.score;
    if (order === "media") return student.grade;
    return absenceOf(student);
  };
  return students.toSorted((left, right) => {
    const byName = left.name.localeCompare(right.name, "pt-BR");
    if (order === "nome") return descending ? -byName : byName;
    const [a, b] = [value(left), value(right)];
    if (a === null || b === null) return a === b ? byName : a === null ? 1 : -1;
    return (descending ? b - a : a - b) || byName;
  });
}

export function anyEvidence(rows: ClassRow[]): boolean {
  return rows.some((row) =>
    row.students.some((student) => student.score !== null || student.held > 0),
  );
}
