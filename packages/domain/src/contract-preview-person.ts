import type { StudentContractPreviewInput } from "./student-contract-preview.js";

type Person = NonNullable<StudentContractPreviewInput["contractingParty"]>;
type Contact = {
  fullName: string;
  birthDate?: string | null;
  cpf?: string | null;
  rg?: string | null;
  documentType: string | null;
  documentNumber: string | null;
  email: string | null;
  phone: string | null;
};
type Address = {
  street: string | null;
  number: string | null;
  complement: string | null;
  neighborhood: string | null;
  postalCode: string | null;
  city: string | null;
  state: string | null;
};

export function contractPreviewPerson(source: Contact | null, address: Address | null): Person {
  return { ...contactFields(source), ...addressFields(address) };
}

function contactFields(
  source: Contact | null,
): Pick<Person, "name" | "birthDate" | "cpf" | "rg" | "phone" | "email"> {
  if (!source)
    return { name: null, birthDate: null, cpf: null, rg: null, phone: null, email: null };
  return {
    name: source.fullName,
    birthDate: source.birthDate ?? null,
    cpf: source.cpf ?? (source.documentType === "CPF" ? source.documentNumber : null),
    rg: source.rg ?? (source.documentType === "RG" ? source.documentNumber : null),
    phone: source.phone,
    email: source.email,
  };
}

function addressFields(address: Address | null): Pick<Person, "address" | "cityState"> {
  if (!address) return { address: null, cityState: null };
  const street = address.street?.trim()
    ? [address.street, address.number, address.complement, address.neighborhood, address.postalCode]
        .filter(Boolean)
        .join(", ")
    : null;
  const cityState =
    address.city?.trim() && address.state?.trim() ? [address.city, address.state].join("/") : null;
  return { address: street, cityState };
}

function missing(value: string | null): boolean {
  return !value?.trim() || /^a conferir$/iu.test(value.trim());
}

type Supplement = Partial<Record<keyof Person, string | undefined>>;
export function supplementContractPerson(
  source: Person,
  { values, today }: { values: Supplement; today: string },
): Person {
  const result = { ...source };
  for (const key of Object.keys(source) as (keyof Person)[]) {
    const value = values[key]?.trim();
    if (value && missing(source[key])) result[key] = contractSupplementValue(key, { value, today });
  }
  return result;
}

function birthDate(value: string, today: string): string | null {
  if (!/^\d{2}\/\d{2}\/\d{4}$/u.test(value)) return null;
  const iso = value.split("/").toReversed().join("-");
  if (iso < "1900-01-01" || iso >= today) return null;
  const instant = iso + "T00:00:00.000Z";
  const date = new Date(instant);
  return Number.isFinite(date.getTime()) && date.toISOString() === instant ? iso : null;
}

export function contractSupplementValue(
  key: keyof Person,
  { value, today }: { value: string; today: string },
): string | null {
  if (missing(value)) return null;
  switch (key) {
    case "birthDate": {
      return birthDate(value, today);
    }
    case "phone": {
      return /^\d{10,11}$/u.test(value.replaceAll(/[()\s-]/gu, "")) ? value : null;
    }
    case "cpf":
    case "rg": {
      return validDocument(key, value) ? value : null;
    }
    case "email": {
      return /^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(value) ? value : null;
    }
    default: {
      return value;
    }
  }
}

function validDocument(key: "cpf" | "rg", value: string): boolean {
  return key === "cpf"
    ? /^\d{11}$/u.test(value.replaceAll(/[.\s-]/gu, ""))
    : /^(?=.*\d)[a-z0-9. -]+$/iu.test(value);
}
