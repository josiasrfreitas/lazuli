import type { Student } from "@lazuli/db";
import { badRequest } from "../trpc/errors.js";

type StoredDocuments = Pick<Student, "documentType" | "documentNumber" | "additionalRg">;
type DocumentInput = {
  cpf?: string | null | undefined;
  rg?: string | null | undefined;
  documentType?: StoredDocuments["documentType"] | undefined;
  documentNumber?: string | null | undefined;
};

// Keep the original pair readable by older clients. With two documents the primary is CPF.
export function personDocuments(person: StoredDocuments): {
  cpf: string | null;
  rg: string | null;
} {
  return {
    cpf: person.documentType === "CPF" ? person.documentNumber : null,
    rg: person.documentType === "RG" ? person.documentNumber : (person.additionalRg ?? null),
  };
}

export function hasDocumentChange(input: DocumentInput): boolean {
  return (
    input.cpf !== undefined ||
    input.rg !== undefined ||
    input.documentType !== undefined ||
    input.documentNumber !== undefined
  );
}

function legacyChange(input: DocumentInput, previous?: StoredDocuments): DocumentInput {
  if (input.documentNumber === undefined) {
    if (input.documentType !== previous?.documentType)
      throw badRequest("Informe o número do documento.");
    return {};
  }
  const type = input.documentType ?? previous?.documentType;
  return type === "CPF" ? { cpf: input.documentNumber } : { rg: input.documentNumber };
}

export function documentData(input: DocumentInput, previous?: StoredDocuments): StoredDocuments {
  const old = previous ? personDocuments(previous) : { cpf: null, rg: null };
  const changes =
    input.documentType !== undefined || input.documentNumber !== undefined
      ? legacyChange(input, previous)
      : input;
  const cpf = changes.cpf === undefined ? old.cpf : changes.cpf;
  const rg = changes.rg === undefined ? old.rg : changes.rg;
  if (cpf) return { documentType: "CPF", documentNumber: cpf, additionalRg: rg };
  return { documentType: rg ? "RG" : null, documentNumber: rg, additionalRg: null };
}
