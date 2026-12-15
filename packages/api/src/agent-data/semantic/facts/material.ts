import { Prisma } from "@lazuli/db/prisma";
import { sql, type AliasedExpression } from "kysely";
import { enrollmentMaterialOutlook } from "../../../finance/index.js";
import { measure, terms } from "../definitions.js";
import { bookDimensions } from "../dimensions.js";
import type { Event, FactScope } from "./types.js";

function coordinationMaterials({ today }: FactScope): AliasedExpression<Event, "event"> {
  // Reuse the queue's static SQL and keep all its values bound in Kysely.
  const outlook = enrollmentMaterialOutlook(Prisma.sql`s.id`);
  const query = sql.join(
    outlook.strings.map((part, index) =>
      index === 0 ? sql.raw(part) : sql`${outlook.values[index - 1]}${sql.raw(part)}`,
    ),
    sql``,
  );
  return sql<Event>`
    (
    with params as (select ${today}::date today)
    select distinct params.today as day, s.id student_id, book.id enrollment_id,
      p.name semestre, case when book.status <> 'REPEAT' then book.stage_id end book_stage,
      case when book.status <> 'REPEAT' then book.code end book_code,
      case book.status when 'ACQUIRE' then 'Pendente' when 'ACQUIRED' then 'Comprado'
        when 'REPEAT' then 'Repete estágio' when 'TRACK_END' then 'Fim da trilha'
        when 'LATER' then 'Mais tarde' when 'NO_PLAN' then 'Sem plano' end situacao_material
    from "Student" s cross join params cross join lateral (${query}) book
    join "Enrollment" e on e.id=book.id join "Class" c on c.id=e.class_id
    join "Semester" p on p.id=c.semester_id
    where s.deleted_at is null and s.status='ACTIVE'
    )
  `.as("event");
}
export const material = {
  name: "material",
  source: coordinationMaterials,
  dimensions: bookDimensions,
  measures: [
    measure("material.alunos", [
      "contracts-receivables",
      "Alunos por material",
      "people",
      "count_distinct",
      terms["Próximo material"].description,
      "São os alunos ativos na consulta de material. Cada um conta uma vez por grupo, mesmo quando ainda não há livro definido.",
      sql<number>`count(distinct event.student_id)::int`,
    ]),
  ],
} as const;
