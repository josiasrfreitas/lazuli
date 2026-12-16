import { readFileSync } from "node:fs";
import { createDbClient } from "../../packages/db/src/client.js";
import { getDatabaseUrl } from "../../packages/db/src/config.js";
import { localDatabase } from "../../packages/api/test/chat/eval/local.js";
import { seedSchool } from "../../scripts/seed/school.js";

const name = localDatabase(getDatabaseUrl());
const database = createDbClient();
try {
  const [target] = await database.$queryRaw<
    { valid: boolean }[]
  >`select current_database()=${name} and inet_server_addr() in ('127.0.0.1','::1') as valid`;
  if (!target?.valid) throw new Error("Destino inválido");
  // A fresh migration has only its journal and the seeded payment methods.
  await database.$executeRawUnsafe(`do $$
    declare relation text; occupied boolean;
    begin
      for relation in select tablename from pg_tables where schemaname='public'
        and tablename not in ('_prisma_migrations','payment_methods')
      loop
        execute format('select exists(select from public.%I)',relation) into occupied;
        if occupied then raise exception 'Base ocupada'; end if;
      end loop;
      if (select count(*) from payment_methods)<>10 then raise exception 'Catálogo divergente'; end if;
    end $$`);
  await seedSchool(database, {
    todayIso: "2026-12-14",
    includeNextSemester: true,
    skipFiles: true,
  });
  await database.$transaction(
    async (tx) => {
      const inserted = await tx.$executeRaw`
      insert into "SemesterPlacement" (id,updated_at,semester_id,student_id,mode,recorded_by_id,
        source_enrollment_id,source_progress_id,declined_at,declined_reason)
      select gen_random_uuid(),now(),target.id,e.student_id,'CONTINUE',actor.id,
        e.id,progress.id,'2026-12-10 15:00Z','Não continuará no próximo período'
      from "Semester" target cross join "User" actor
      join "Enrollment" e on e.deleted_at is null
      join "Student" s on s.id=e.student_id and s.deleted_at is null
      join "Class" c on c.id=e.class_id
      join "Semester" origin on origin.id=c.semester_id
      join "PedagogicalProgress" progress on progress.enrollment_id=e.id and progress.deleted_at is null
      where target.name='2027.1' and origin.name='2026.2' and actor.role='SYSTEM_ADMIN'
        and not exists(select from "SemesterPlacement" p where p.semester_id=target.id and p.student_id=s.id)
      order by c.portal_class_name collate "C",s.full_name collate "C" limit 1`;
      if (inserted !== 1) throw new Error("Desistência ausente");
      for (const statement of readFileSync(new URL("./extend.sql", import.meta.url), "utf8")
        .split(";")
        .filter((s) => s.trim()))
        await tx.$executeRawUnsafe(statement);
      if (name === "chat_eval_completa365") {
        for (const statement of readFileSync(new URL("./ampliar.sql", import.meta.url), "utf8")
          .split(";")
          .filter((s) => s.trim()))
          await tx.$executeRawUnsafe(statement);
      }
      await tx.$executeRawUnsafe("create schema chat_eval");
      await tx.$executeRawUnsafe(`create table chat_eval.snapshot as
      select current_database() as database_name,oid as database_oid, 2 as version
      from pg_database where datname=current_database()`);
      // Even a write outside the measured aggregates invalidates this snapshot.
      await tx.$executeRawUnsafe(`create function chat_eval.invalidate() returns trigger
      language plpgsql as $$begin delete from chat_eval.snapshot; return null; end$$`);
      await tx.$executeRawUnsafe(`do $$
      declare relation text;
      begin
        for relation in select tablename from pg_tables where schemaname='public' loop
          execute format('create trigger invalidate_chat_eval after insert or update or delete or truncate on public.%I
            for each statement execute function chat_eval.invalidate()',relation);
        end loop;
      end $$`);
    },
    { timeout: 60000 },
  );
} finally {
  await database.$disconnect();
}
