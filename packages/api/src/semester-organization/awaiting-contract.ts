import { sql, type RawBuilder } from "kysely";
import type { TransactionClient } from "@lazuli/db";

/**
 * The one rule for "the place is taken, and the re-enrollment is not confirmed yet": the student was
 * published in the semester without a contract, and none covers the entry day since. It is about the
 * person in the semester, so changing classes does not settle it. A contract ended after the entry
 * did cover it. The re-enrollment campaign, the home page and the formation board all read it.
 */
export function awaitsContract(person: {
  studentId: RawBuilder<string>;
  semesterId: RawBuilder<string>;
}): RawBuilder<boolean> {
  return sql<boolean>`
    exists (
      select from "SemesterPlacement" pending
      join "Semester" term on term.id=pending.semester_id
      cross join lateral (select coalesce(pending.effective_date,term.start_date) entry_on) entry
      where pending.student_id=${person.studentId} and pending.semester_id=${person.semesterId}
        and pending.deleted_at is null and pending.published_at is not null
        and pending.published_evidence->>'contractStatus'='MISSING'
        and not exists (
          select from "Contract" covering where covering.student_id=pending.student_id
            and covering.deleted_at is null
            and entry.entry_on between covering.starts_on and covering.ends_on
            and (covering.terminated_at is null
              or (covering.terminated_at at time zone 'America/Sao_Paulo')::date>entry.entry_on)
        )
    )
  `;
}

export async function studentsAwaitingContract(
  database: Pick<TransactionClient, "$kysely">,
  semesterId: string,
): Promise<ReadonlySet<string>> {
  const rows = await database.$kysely
    .selectFrom("SemesterPlacement as placement")
    .select("placement.student_id as studentId")
    .distinct()
    .where("placement.semester_id", "=", semesterId)
    .where("placement.deleted_at", "is", null)
    .where(
      awaitsContract({
        studentId: sql.ref("placement.student_id"),
        semesterId: sql.ref("placement.semester_id"),
      }),
    )
    .execute();
  return new Set(rows.map((row) => row.studentId));
}
