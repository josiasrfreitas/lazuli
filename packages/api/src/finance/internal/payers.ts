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
  createdAt?: Date;
}): Promise<Payer> {
  return input.database.payer.create({
    data: {
      name: input.values.name,
      documentType: input.values.documentType ?? null,
      documentNumber: input.values.documentNumber ?? null,
      additionalRg: input.values.additionalRg ?? null,
      phone: input.values.phone ?? null,
      email: input.values.email ?? null,
      ...(input.createdAt && { createdAt: input.createdAt }),
      createdById: input.staffUserId,
      updatedById: input.staffUserId,
    },
  });
}

type PersonDocuments = {
  documentNumber?: string | null | undefined;
  additionalRg?: string | null | undefined;
};
export type Person = PersonDocuments & {
  name?: string | undefined;
  email?: string | null | undefined;
};
const documentsOf = ({ documentNumber, additionalRg }: PersonDocuments): string[] =>
  [...new Set([documentNumber, additionalRg].map((value) => plainDocument(value ?? "")))]
    .filter((document) => document !== "")
    .toSorted((left, right) => left.localeCompare(right));
const plainText = (value: string | null | undefined): string =>
  (value ?? "").trim().replaceAll(/\s+/gu, " ").toLowerCase();
/** Both are needed to say it may be the same person. */
const contactOf = ({ name, email }: Person): { name: string; email: string } | null => {
  const contact = { name: plainText(name), email: plainText(email) };
  return contact.name && contact.email ? contact : null;
};

type Match = KnownPayer & { byDocument: boolean };
async function matchesOf(
  database: Pick<FinanceDatabase, "$queryRaw">,
  person: Person,
): Promise<Match[]> {
  const documents = documentsOf(person);
  const contact = contactOf(person);
  if (documents.length === 0 && !contact) return [];
  return database.$queryRaw<Match[]>`
    SELECT id, name, documents && ${documents}::text[] AS "byDocument"
    FROM "Payer", LATERAL (SELECT array_remove(ARRAY[
      upper(regexp_replace(coalesce(document_number, ''), '[^0-9A-Za-z]', '', 'g')),
      upper(regexp_replace(coalesce(additional_rg, ''), '[^0-9A-Za-z]', '', 'g')),
      upper(regexp_replace(coalesce(tax_id, ''), '[^0-9A-Za-z]', '', 'g'))
    ], '') AS documents) known
    WHERE deleted_at IS NULL AND (
      documents && ${documents}::text[]
      OR ((cardinality(documents) = 0 OR ${documents.length === 0})
        AND lower(regexp_replace(trim(name), '[[:space:]]+', ' ', 'g')) = ${contact?.name ?? null}
        AND lower(trim(email)) = ${contact?.email ?? null})
    )
    ORDER BY created_at, id
  `;
}

/**
 * Who is on record with any of these documents, as the main one or as the additional RG, however
 * they were typed. When one side has no document, the same name with the same e-mail tells that it
 * may be the same person. Oldest first.
 */
export async function payersWithDocument(
  database: Pick<FinanceDatabase, "$queryRaw">,
  person: Person,
): Promise<KnownPayer[]> {
  const rows = await matchesOf(database, person);
  return rows.map(({ id, name }) => ({ id, name }));
}

/** One person is one record. Held until the end, so two requests cannot both find nobody. */
export async function assertNewPerson(database: FinanceDatabase, person: Person): Promise<void> {
  const contact = contactOf(person);
  // Always in the same order, so two requests with the documents swapped wait for each other.
  const keys = [
    ...documentsOf(person).map((document) => `payer-document:${document}`),
    ...(contact ? [`payer-contact:${contact.name}:${contact.email}`] : []),
  ];
  for (const key of keys)
    await database.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))`;
  const [known] = await matchesOf(database, person);
  if (known)
    throw badRequest(
      `${known.byDocument ? `Este documento já é de ${known.name}, que está no cadastro.` : `${known.name} já está no cadastro com este nome e este e-mail, sem documento.`} Escolha esse pagador ou confirme que é outra pessoa.`,
    );
}
