import type { Payer } from "@lazuli/db";
import { badRequest } from "../../trpc/errors.js";
import type {
  CreateMonthlyContractInput,
  payerCreateProcedureInputSchema,
  z,
} from "@lazuli/validators";

import type { FinanceDatabase } from "./shared.js";

type KnownPayer = { id: string; name: string };
const plainDocument = (value: string): string => value.replaceAll(/[^\da-z]/giu, "").toUpperCase();

export type CreatePayerInput = z.infer<typeof payerCreateProcedureInputSchema>;

export async function createContractPayer(input: {
  database: FinanceDatabase;
  values: NonNullable<CreateMonthlyContractInput["newPayer"]>;
  staffUserId: string;
}): Promise<Payer> {
  return input.database.payer.create({
    data: {
      name: input.values.name,
      phone: input.values.phone ?? null,
      email: input.values.email ?? null,
      documentType: input.values.documentType ?? null,
      documentNumber: input.values.documentNumber ?? null,
      additionalRg: input.values.additionalRg ?? null,
      createdById: input.staffUserId,
      updatedById: input.staffUserId,
    },
  });
}

export async function createPayer(input: {
  database: FinanceDatabase;
  values: CreatePayerInput;
  staffUserId: string;
}): Promise<Payer> {
  return input.database.payer.create({
    data: {
      name: input.values.name,
      documentType: input.values.documentType ?? null,
      documentNumber: input.values.documentNumber ?? null,
      additionalRg: input.values.additionalRg ?? null,
      phone: input.values.phone ?? null,
      email: input.values.email ?? null,
      createdById: input.staffUserId,
      updatedById: input.staffUserId,
    },
  });
}

/** Who is on record with this CPF or RG, however either of them was typed. Oldest first. */
export async function payersWithDocument(
  database: Pick<FinanceDatabase, "$queryRaw">,
  documentNumber: string,
): Promise<KnownPayer[]> {
  const document = plainDocument(documentNumber);
  if (document === "") return [];
  return database.$queryRaw<KnownPayer[]>`
    SELECT id, name FROM "Payer"
    WHERE deleted_at IS NULL AND ${document} IN (
      upper(regexp_replace(coalesce(document_number, ''), '[^0-9A-Za-z]', '', 'g')),
      upper(regexp_replace(coalesce(additional_rg, ''), '[^0-9A-Za-z]', '', 'g')),
      upper(regexp_replace(coalesce(tax_id, ''), '[^0-9A-Za-z]', '', 'g'))
    )
    ORDER BY created_at, id
  `;
}

/** One person is one record. Held until the end, so two requests cannot both find nobody. */
export async function assertNewPerson(
  database: FinanceDatabase,
  documentNumber: string,
): Promise<void> {
  const key = `payer-document:${plainDocument(documentNumber)}`;
  await database.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))`;
  const [known] = await payersWithDocument(database, documentNumber);
  if (known)
    throw badRequest(
      `Este documento já é de ${known.name}, que está no cadastro. Escolha esse pagador ou confirme que é outra pessoa.`,
    );
}
