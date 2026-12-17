import type { TransactionClient } from "./client.js";
import { Prisma } from "./generated/prisma/client.js";

/** Run after the last old writer stops. The interactive path already holds the student lock. */
export async function importLegacyNotes(
  database: Pick<TransactionClient, "$executeRaw">,
  studentId?: string,
): Promise<number> {
  const filter = studentId ? Prisma.sql`AND s.id = ${studentId}::uuid` : Prisma.empty;
  return database.$executeRaw`
 WITH candidates AS (
 SELECT s.id,s.notes FROM "Student" s
 WHERE s.notes IS NOT NULL AND s.notes <> '' ${filter}
 AND NOT EXISTS (SELECT 1 FROM "Note" n WHERE n."importedFor"=s.id)
 ORDER BY s.id LIMIT 100 FOR UPDATE OF s
 ), imported AS (
 INSERT INTO "Note" (id,"studentId","importedFor","profileSlot",subject,body,updated_at)
 SELECT gen_random_uuid(),id,id,true,'GENERAL',notes,now() FROM candidates
 ON CONFLICT ("importedFor") DO NOTHING
 RETURNING id,subject,body
 )
 INSERT INTO "NoteRevision" (id,"noteId",subject,body,version,updated_at)
 SELECT gen_random_uuid(),id,subject,body,1,now() FROM imported`;
}
