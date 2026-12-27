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

export type PersonDocuments = {
  documentNumber?: string | null | undefined;
  additionalRg?: string | null | undefined;
};
const documentsOf = ({ documentNumber, additionalRg }: PersonDocuments): string[] =>
  [...new Set([documentNumber, additionalRg].map((value) => plainDocument(value ?? "")))]
    .filter((document) => document !== "")
    .toSorted((left, right) => left.localeCompare(right));

/**
 * Who is on record with any of these documents, as the main one or as the additional RG, however
 * they were typed. Oldest first.
 */
export async function payersWithDocument(
  database: Pick<FinanceDatabase, "$queryRaw">,
  person: PersonDocuments,
): Promise<KnownPayer[]> {
  const documents = documentsOf(person);
  if (documents.length === 0) return [];
  return database.$queryRaw<KnownPayer[]>`
    SELECT id, name FROM "Payer"
    WHERE deleted_at IS NULL AND ${documents}::text[] && ARRAY[
      upper(regexp_replace(coalesce(document_number, ''), '[^0-9A-Za-z]', '', 'g')),
      upper(regexp_replace(coalesce(additional_rg, ''), '[^0-9A-Za-z]', '', 'g')),
      upper(regexp_replace(coalesce(tax_id, ''), '[^0-9A-Za-z]', '', 'g'))
    ]
    ORDER BY created_at, id
  `;
}

/** One person is one record. Held until the end, so two requests cannot both find nobody. */
export async function assertNewPerson(
  database: FinanceDatabase,
  person: PersonDocuments,
): Promise<void> {
  // Always in the same order, so two requests with the documents swapped wait for each other.
  for (const document of documentsOf(person)) {
    const key = `payer-document:${document}`;
    await database.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))`;
  }
  const [known] = await payersWithDocument(database, person);
  if (known)
    throw badRequest(
      `Este documento já é de ${known.name}, que está no cadastro. Escolha esse pagador ou confirme que é outra pessoa.`,
    );
}
