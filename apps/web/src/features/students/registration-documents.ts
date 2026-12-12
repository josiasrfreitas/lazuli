type RegisteredPerson = {
  cpf?: string | null;
  rg?: string | null;
  documentType: string | null;
  documentNumber: string | null;
};

export function registrationDocuments(person: RegisteredPerson | null | undefined): {
  cpf: string;
  rg: string;
} {
  if (!person) return { cpf: "", rg: "" };
  return {
    cpf: person.cpf ?? (person.documentType === "CPF" ? person.documentNumber : null) ?? "",
    rg: person.rg ?? (person.documentType === "RG" ? person.documentNumber : null) ?? "",
  };
}
