import copyPt from "../../../i18n/pt";
import {
  contractPreviewPerson,
  contractSupplementValue,
  type StudentContractPreviewInput,
} from "@lazuli/domain";
import type { RouterInputs } from "@lazuli/api";
import type { StudentProfile } from "./logic";
import { maskDateBR, maskPhoneBR } from "~/lib/masks";

export type Signer = "student" | "guardian" | "other";
type SaveRequest = RouterInputs["students"]["saveContractDetails"];
type Address = Omit<NonNullable<StudentProfile["address"]>, "id">;
type Person = NonNullable<StudentContractPreviewInput["contractingParty"]>;
const CPF_DIGITS = 11;
const CEP_DIGITS = 8;
export const fields = {
  cpf: { label: "CPF", placeholder: "000.000.000-00", maxLength: 14 },
  rg: { label: "RG", placeholder: copyPt.rgNumber, maxLength: 30 },
  birthDate: { label: copyPt.dateOfBirth, placeholder: copyPt.ddMmYyyyLabel, maxLength: 10 },
  name: { label: copyPt.name, placeholder: copyPt.fullName, maxLength: 150 },
  phone: { label: copyPt.phone, placeholder: "(11) 99999-9999", maxLength: 15 },
  email: { label: copyPt.email, placeholder: copyPt.nameExampleCom, maxLength: 200 },
  street: { label: copyPt.streetOrAvenue, placeholder: copyPt.eGRuaDasFlores, maxLength: 200 },
  number: { label: copyPt.number, placeholder: "120 ou s/n", maxLength: 30 },
  complement: { label: copyPt.addressLine2, placeholder: "Apto. 201", maxLength: 100 },
  neighborhood: { label: copyPt.neighborhood, placeholder: copyPt.eGCentre, maxLength: 100 },
  city: { label: copyPt.city, placeholder: copyPt.eGMaceio, maxLength: 100 },
  state: { label: "UF", placeholder: "AL", maxLength: 2 },
  postalCode: { label: "CEP", placeholder: "00000-000", maxLength: 9 },
} as const;
export type Key = keyof typeof fields;
export type Values = Partial<Record<Key, string>>;
export const keys = Object.keys(fields) as Key[];
const addressFields: Address = {
  street: null,
  number: null,
  complement: null,
  neighborhood: null,
  city: null,
  state: null,
  postalCode: null,
};
function isAddress(key: Key): key is keyof Address {
  return Object.hasOwn(addressFields, key);
}
function present(text: string | null | undefined): boolean {
  return Boolean(text?.trim() && !/^a conferir$/iu.test(text.trim()));
}
export function missingKeys(profile: StudentProfile, who: Signer): Key[] {
  const guardian = who === "guardian" ? profile.guardian : null;
  const contact = who === "student" ? profile.contact : guardian;
  const address = who === "student" ? profile.address : guardian?.address;
  const person = contractPreviewPerson(contact, address ?? null);
  return keys.filter((key) => !present(isAddress(key) ? address?.[key] : person[key]));
}
export function maskValue(key: Key, raw: string): string {
  switch (key) {
    case "birthDate": {
      return maskDateBR(raw);
    }
    case "phone": {
      return maskPhoneBR(raw);
    }
    case "cpf": {
      return raw
        .replaceAll(/\D/gu, "")
        .slice(0, CPF_DIGITS)
        .replace(/^(\d{3})(\d)/u, "$1.$2")
        .replace(/^(\d{3}\.\d{3})(\d)/u, "$1.$2")
        .replace(/(\d{3})(\d{1,2})$/u, "$1-$2");
    }
    case "state": {
      return raw.replaceAll(/[^a-z]/giu, "").toUpperCase();
    }
    case "postalCode": {
      return raw
        .replaceAll(/\D/gu, "")
        .slice(0, CEP_DIGITS)
        .replace(/^(\d{5})(\d)/u, "$1-$2");
    }
    default: {
      return raw;
    }
  }
}
export function validatedValue(
  key: Key,
  { raw, today }: { raw: string; today: string },
): string | null {
  const value = raw.trim();
  if (!present(value)) return null;
  if (key === "state") return /^[A-Z]{2}$/u.test(value) ? value : null;
  if (key === "postalCode") return /^\d{5}-\d{3}$/u.test(value) ? value : null;
  if (isAddress(key)) return value;
  const valid = contractSupplementValue(key, { value, today });
  return valid && (key === "cpf" || key === "phone") ? valid.replaceAll(/\D/gu, "") : valid;
}
export function requiredKey(
  key: Key,
  { absent, values }: { absent: Key[]; values: Values },
): boolean {
  if (key === "cpf" || key === "rg")
    return (
      absent.includes("cpf") && absent.includes("rg") && !values.cpf?.trim() && !values.rg?.trim()
    );
  return !["complement", "postalCode", "number", "neighborhood"].includes(key);
}
export function patchFor(values: Values, today: string): SaveRequest["studentValues"] {
  const patch: SaveRequest["studentValues"] = {};
  for (const key of keys) {
    const value = validatedValue(key, { raw: values[key] ?? "", today });
    if (!value) continue;
    if (isAddress(key)) {
      patch.address ??= {};
      patch.address[key] = value;
    } else patch[key] = value;
  }
  return patch;
}
export function saveRequest(
  profile: StudentProfile,
  { who, values, today }: { who: Signer; values: Values; today: string },
): SaveRequest | null {
  if (who === "other") return null;
  const patch = patchFor(values, today);
  if (Object.keys(patch).length === 0) return null;
  const studentId = profile.id;
  if (who === "student") return { studentId, studentValues: patch };
  return profile.guardian
    ? { studentId, studentValues: {}, guardianId: profile.guardian.id, guardianValues: patch }
    : null;
}
export function otherParty(values: Values): Partial<Record<keyof Person, string>> {
  const address = { ...addressFields };
  const supplements: Partial<Record<keyof Person, string>> = {};
  for (const key of keys) {
    const value = values[key]?.trim();
    if (!value) continue;
    if (isAddress(key)) address[key] = value;
    else supplements[key] = value;
  }
  const formatted = contractPreviewPerson(null, address);
  if (formatted.address) supplements.address = formatted.address;
  if (formatted.cityState) supplements.cityState = formatted.cityState;
  return supplements;
}
