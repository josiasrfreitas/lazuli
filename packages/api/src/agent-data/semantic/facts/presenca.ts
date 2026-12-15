import { sql, type AliasedExpression } from "kysely";
import type { Event, FactScope } from "./types.js";
import { terms, measure } from "../definitions.js";
import { common, week } from "../dimensions.js";
type Mark = Event & { presente: number };
function marks({ db, today }: FactScope): AliasedExpression<Mark, "event"> {
  return db
    .selectFrom("Attendance as mark")
    .innerJoin("ClassSession as session", "session.id", "mark.class_session_id")
    .innerJoin("Enrollment as enrollment", (join) =>
      join
        .onRef("enrollment.id", "=", "mark.enrollment_id")
        .onRef("enrollment.class_id", "=", "session.class_id"),
    )
    .select([
      "session.date as day",
      "mark.id as mark_id",
      "enrollment.student_id",
      "enrollment.id as enrollment_id",
      sql<number>`(mark.status='PRESENT')::int`.as("presente"),
    ])
    .where("session.deleted_at", "is", null)
    .where("mark.deleted_at", "is", null)
    .where("enrollment.deleted_at", "is", null)
    .where("session.status", "!=", "CANCELLED")
    .where("session.attendance_confirmed_at", "is not", null)
    .where("session.date", "<=", sql<Date>`${today}::date`)
    .as("event");
}

export const chamada = {
  source: marks,
  name: "chamada",
  dimensions: [...common, week],
  measures: [
    measure("chamada.presencas", [
      "administrative",
      "Presenças",
      "lessons",
      "sum",
      "Marcações confirmadas de presença, sem reposição",
      "É a quantidade de presenças confirmadas. Aulas canceladas e reposições ficam de fora.",
      sql<number>`coalesce(sum(presente),0)::int`,
    ]),
    measure("chamada.marcacoes", [
      "administrative",
      "Marcações",
      "lessons",
      "count",
      "Marcações confirmadas de presença ou ausência",
      "É a soma das presenças e faltas confirmadas. Aulas canceladas e reposições ficam de fora.",
      sql<number>`count(*)::int`,
    ]),
    measure("chamada.frequencia", [
      "administrative",
      "Frequência bruta (%)",
      "ratio",
      "ratio",
      terms["Frequência bruta"].description,
      "É a porcentagem de presenças entre as presenças e faltas confirmadas. Reposições não compensam faltas aqui.",
      sql<number>`round(100.0*sum(presente)/nullif(count(*),0),2)::float8`,
    ]),
  ],
} as const;
