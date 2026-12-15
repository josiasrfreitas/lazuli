import { firstDay, lastDay } from "../period.js";
import { sql, type AliasedExpression, type RawBuilder } from "kysely";
import type { Event, FactScope } from "./types.js";
import { terms, measure } from "../definitions.js";
import { common } from "../dimensions.js";
type Membership = Event & { student_id: string; enrollment_id: string };

// A stock, never the sum of monthly headcounts. Without a time grouping use the final cut.
function cuts({ request, today }: FactScope): RawBuilder<{ day: Date }> {
  if (!request.period) return sql`select ${today}::date as day`;
  const first = firstDay(request.period.from);
  const end = sql`least(${today}::date,${lastDay(request.period.to)})`;
  if (!request.groupBy.includes("mes") && !request.groupBy.includes("ano"))
    return sql`select ${end} as day where ${end}>=${first}::date`;
  const bucket = request.groupBy.includes("mes")
    ? sql`month_start`
    : sql`date_trunc('year',month_start)`;
  return sql`
    select least(${end},max(month_start+interval '1 month - 1 day')::date) as day
    from generate_series(date_trunc('month',${first}::timestamp),${end}::timestamp,interval '1 month') month_start group by ${bucket}
  `;
}

function memberships(scope: FactScope): AliasedExpression<Membership, "event"> {
  return scope.db
    .selectFrom(sql<{ day: Date }>`(${cuts(scope)})`.as("cut"))
    .innerJoin("Enrollment as enrollment", (join) =>
      join.onRef("enrollment.entry_date", "<=", "cut.day"),
    )
    .select(["cut.day", "enrollment.student_id", "enrollment.id as enrollment_id"])
    .where("enrollment.deleted_at", "is", null)
    .where((eb) =>
      eb.or([
        eb("enrollment.exit_date", "is", null),
        eb("enrollment.exit_date", ">", eb.ref("cut.day")),
      ]),
    )
    .where((eb) =>
      eb.not(
        eb.exists(
          eb
            .selectFrom("EnrollmentAction as action")
            .select("action.id")
            .whereRef("action.enrollment_id", "=", "enrollment.id")
            .where("action.deleted_at", "is", null)
            .where("action.status", "=", "SCHEDULED")
            .where("action.kind", "in", ["PAUSE", "EXIT"])
            .whereRef("action.effective_date", "<=", "cut.day"),
        ),
      ),
    )
    .as("event");
}

export const matricula = {
  source: memberships,
  name: "matricula",
  dimensions: common,
  measures: [
    measure("matricula.ativos", [
      "administrative",
      "Alunos com matrícula vigente",
      "people",
      "count_distinct",
      terms["Aluno ativo"].description,
      "São os alunos com matrícula em vigor no fim de cada período ou hoje, se o período ainda não terminou. Sem período definido, vale hoje. Cada aluno conta uma vez no grupo.",
      sql<number>`count(distinct student_id)::int`,
    ]),
  ],
} as const;
