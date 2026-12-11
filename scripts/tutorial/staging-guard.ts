/**
 * Guarda dos cenários do vídeo tutorial: só aceitam o banco `lazuli_staging`.
 *
 * Os seeds de desenvolvimento recusam bancos remotos; estes fazem o contrário e recusam
 * qualquer banco que não seja o de staging, inclusive qualquer nome que contenha "prod".
 */
import { createDbClient, type DatabaseClient } from "../../packages/db/src/client.js";

export function stagingDatabase(): DatabaseClient {
  const raw = process.env.DATABASE_URL ?? "";
  if (/prod/i.test(raw)) throw new Error("Recusado: a URL do banco menciona produção.");
  const url = new URL(raw);
  if (url.pathname !== "/lazuli_staging" || process.env.LAZULI_ENV !== "staging")
    throw new Error(
      "Os cenários do tutorial só rodam no banco lazuli_staging (LAZULI_ENV=staging).",
    );
  return createDbClient(raw);
}

/** E-mails em domínio `.local`: nenhum provedor entrega mensagens para eles. */
export const TUTORIAL_ADMIN = {
  email: "tutorial.secretaria@lazuli.local",
  name: "Luciana Prado",
} as const;

export const TUTORIAL_TEACHER = {
  email: "tutorial.professor@lazuli.local",
  name: "Rafael Tavares",
} as const;

export const TUTORIAL_COORDINATION = {
  email: "tutorial.coordenacao@lazuli.local",
  name: "Helena Duarte",
} as const;

export async function requireUser(database: DatabaseClient, email: string): Promise<string> {
  const user = await database.user.findUniqueOrThrow({ where: { email }, select: { id: true } });
  return user.id;
}
