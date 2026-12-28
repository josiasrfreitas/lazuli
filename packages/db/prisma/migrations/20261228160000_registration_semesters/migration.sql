-- The semesters of each registration (matrícula), one or many. Only a new table, so the previous
-- version keeps working without it.
SET LOCAL lock_timeout = '5s';

-- CreateTable
CREATE TABLE "registration_semesters" (
    "registration_id" UUID NOT NULL,
    "semester_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "registration_semesters_pkey" PRIMARY KEY ("registration_id","semester_id")
);

-- CreateIndex
CREATE INDEX "registration_semesters_semester_id_idx" ON "registration_semesters"("semester_id");

-- AddForeignKey
ALTER TABLE "registration_semesters" ADD CONSTRAINT "registration_semesters_registration_id_fkey" FOREIGN KEY ("registration_id") REFERENCES "registrations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "registration_semesters" ADD CONSTRAINT "registration_semesters_semester_id_fkey" FOREIGN KEY ("semester_id") REFERENCES "Semester"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- The ones already on record, by the rule of `semestersOf`: at least half of the semester, or a
-- month of it with a class; else the semesters of the classes, else the first one it reaches.
WITH span AS (
  SELECT reg.id, coalesce(agreed.starts_on, reg.starts_on) AS first_day,
    coalesce(
      least(agreed.ends_on, (agreed.terminated_at AT TIME ZONE 'America/Sao_Paulo')::date - 1),
      least(reg.ends_on, reg.ended_on - 1)
    ) AS last_day
  FROM "registrations" reg
  LEFT JOIN "Contract" agreed ON agreed.registration_id = reg.id AND agreed.deleted_at IS NULL
  WHERE reg.deleted_at IS NULL
), pair AS (
  SELECT span.id, period.id AS semester_id, period.start_date,
    -- Without both dates there is nothing to measure: least and greatest would skip the missing one.
    CASE WHEN span.first_day IS NULL OR span.last_day IS NULL THEN 0
      ELSE greatest(0, least(span.last_day, period.end_date)
        - greatest(span.first_day, period.start_date) + 1) END AS shared,
    period.end_date - period.start_date + 1 AS length,
    coalesce(period.end_date >= span.first_day AND period.start_date <= span.last_day, false) AS reached,
    EXISTS (SELECT 1 FROM "registration_enrollments" link
      JOIN "Enrollment" stay ON stay.id = link.enrollment_id AND stay.deleted_at IS NULL
      JOIN "Class" class ON class.id = stay.class_id AND class.deleted_at IS NULL
      WHERE link.registration_id = span.id AND class.semester_id = period.id) AS attended
  FROM span CROSS JOIN "Semester" period WHERE period.deleted_at IS NULL
), ranked AS (
  SELECT *, CASE WHEN shared * 2 >= length OR (attended AND shared >= 30) THEN 1
    WHEN attended THEN 2 WHEN reached THEN 3 END AS rank
  FROM pair
), best AS (
  SELECT *, min(rank) OVER (PARTITION BY id) AS top,
    row_number() OVER (PARTITION BY id, rank ORDER BY start_date, semester_id) AS place
  FROM ranked WHERE rank IS NOT NULL
)
INSERT INTO "registration_semesters" ("registration_id", "semester_id")
SELECT id, semester_id FROM best WHERE rank = top AND (rank < 3 OR place = 1);
