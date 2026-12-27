import type { DatabaseClient } from "@lazuli/db";
import { enrolledOn } from "@lazuli/db/enrollment-on";
import { saoPauloDateOnly } from "@lazuli/domain";
import type { Namesake } from "@lazuli/validators";

type NamesakeDatabase = Pick<DatabaseClient, "$queryRaw" | "student">;

/** Class and responsible of the students, among those asked, whose full name somebody else has. */
export async function loadNamesakes(
  database: NamesakeDatabase,
  { studentIds, now }: { studentIds: readonly string[]; now: Date },
): Promise<Map<string, Namesake>> {
  const ids = [...new Set(studentIds)];
  if (ids.length === 0) return new Map();
  const repeated = await database.$queryRaw<{ id: string }[]>`
    SELECT asked.id
    FROM "Student" asked
    WHERE asked.id = ANY(${ids}::uuid[])
      AND EXISTS (
        SELECT 1
        FROM "Student" other
        WHERE other.id <> asked.id
          AND other.deleted_at IS NULL
          AND lower(btrim(other.full_name)) = lower(btrim(asked.full_name))
      )
  `;
  if (repeated.length === 0) return new Map();
  const students = await database.student.findMany({
    where: { id: { in: repeated.map((row) => row.id) } },
    select: {
      id: true,
      guardian: { select: { fullName: true, deletedAt: true } },
      enrollments: {
        where: enrolledOn(new Date(saoPauloDateOnly(now))),
        orderBy: { entryDate: "desc" },
        take: 1,
        select: { class: { select: { portalClassName: true } } },
      },
    },
  });
  return new Map(
    students.map(({ id, guardian, enrollments }) => [
      id,
      {
        className: enrollments[0]?.class.portalClassName ?? null,
        responsible: guardian && !guardian.deletedAt ? guardian.fullName : null,
      },
    ]),
  );
}

export type NamedStudent = { studentId: string; fullName: string; namesake?: Namesake };

/** A student as the finance screens name them. */
export function namedStudent(
  { studentId, fullName }: { studentId: string; fullName: string },
  namesakes: ReadonlyMap<string, Namesake>,
): NamedStudent {
  const namesake = namesakes.get(studentId);
  return { studentId, fullName, ...(namesake ? { namesake } : {}) };
}
