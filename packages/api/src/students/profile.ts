import type { Address, Guardian, Student } from "@lazuli/db";

import { toWhatsAppUrl } from "@lazuli/domain";
import type { Namesake } from "@lazuli/validators";

import { personDocuments } from "./documents.js";
import { toDateOnlyString } from "./date-rules.js";

type AddressProfile = {
  city: string | null;
  complement: string | null;
  id: string;
  neighborhood: string | null;
  number: string | null;
  postalCode: string | null;
  state: string | null;
  street: string | null;
};

type GuardianProfile = {
  birthDate?: string | null;
  cpf?: string | null;
  rg?: string | null;
  address: AddressProfile | null;
  documentNumber: string | null;
  documentType: string | null;
  email: string | null;
  fullName: string;
  id: string;
  phone: string | null;
  relationship: string | null;
};

type StudentRecord = Student & {
  enrollments?: { id: string }[];
  contracts?: { id: string }[];
  _count?: { enrollments: number };
  address: Address | null;
  guardian: (Guardian & { address: Address | null }) | null;
};

export type StudentProfile = {
  availableStatuses: Student["status"][];
  isScholarshipStudent?: boolean;
  hasPptEnrollment?: boolean;
  hasCurrentEnrollment?: boolean;
  address: AddressProfile | null;
  attendanceSummary: { semesters: [] };
  classes: [];
  contact: {
    cpf?: string | null;
    rg?: string | null;
    birthDate: string | null;
    documentNumber: string | null;
    documentType: string | null;
    email: string | null;
    fullName: string;
    phone: string | null;
    status: Student["status"];
  };
  finance: { installments: []; openOrders: []; paymentHistory: [] };
  guardian: GuardianProfile | null;
  id: string;
  /** Set when another student has the same full name. */
  namesake?: Namesake;
  notes: string | null;
  notesVersion?: number;
  profileNoteId?: string | null;
  whatsAppUrl: string | null;
};

export function toStudentProfile(
  student: StudentRecord,
  { availableStatuses, finance }: { availableStatuses: Student["status"][]; finance: boolean },
): StudentProfile {
  return {
    id: student.id,
    availableStatuses,
    hasPptEnrollment: Boolean(student.enrollments?.length),
    hasCurrentEnrollment: (student._count?.enrollments ?? 0) > 0,
    ...(finance ? { isScholarshipStudent: Boolean(student.contracts?.length) } : {}),
    contact: {
      ...personDocuments(student),
      birthDate: toDateOnlyString(student.birthDate),
      documentNumber: student.documentNumber,
      documentType: student.documentType,
      email: student.email,
      fullName: student.fullName,
      phone: student.phone,
      status: student.status,
    },
    address: toAddressProfile(student.address),
    guardian: toGuardianProfile(student.guardian),
    notes: student.notes,
    whatsAppUrl: toWhatsAppUrl(student.phone),
    classes: [],
    attendanceSummary: { semesters: [] },
    finance: { openOrders: [], installments: [], paymentHistory: [] },
  };
}

function toGuardianProfile(guardian: StudentRecord["guardian"]): GuardianProfile | null {
  if (guardian === null || guardian.deletedAt) {
    return null;
  }

  return {
    id: guardian.id,
    ...personDocuments(guardian),
    birthDate: toDateOnlyString(guardian.birthDate ?? null),
    address: toAddressProfile(guardian.address),
    documentNumber: guardian.documentNumber,
    documentType: guardian.documentType,
    email: guardian.email,
    fullName: guardian.fullName,
    phone: guardian.phone,
    relationship: guardian.relationship,
  };
}

function toAddressProfile(address: Address | null): AddressProfile | null {
  if (address === null) {
    return null;
  }

  return {
    id: address.id,
    city: address.city,
    complement: address.complement,
    neighborhood: address.neighborhood,
    number: address.number,
    postalCode: address.postalCode,
    state: address.state,
    street: address.street,
  };
}
