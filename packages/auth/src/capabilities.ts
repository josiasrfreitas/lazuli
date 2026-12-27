import type { StaffRole } from "./staff-access.js";

const CONTRACTS_RECEIVABLES = "contracts-receivables";

/**
 * The single source for what each staff profile may see. The API gates on it, and the web app
 * derives pages, navigation and controls from the same map.
 *
 * Only the data classes below are separated by profile. Everything else an administrative
 * profile reaches is decided by {@link isAdministrativeRole} alone. This module has no server
 * dependency, so client code imports it through `@lazuli/auth/capabilities`.
 */
export const CAPABILITIES = [
  /** Expenses, payable installments, supplier payments and their proofs. */
  "expenses",
  /** School-level billing: how much came in and is expected, analytics, totals, average ticket. */
  "revenue-totals",
  /** One payer's or student's contracts, receivables, ledger, overdue state and payment proofs. */
  CONTRACTS_RECEIVABLES,
  /** Collaborator and teacher registration data, and administering those records. */
  "staff-records",
  /** Any metric that exposes or ranks an individual teacher. A teacher's own view is scope. */
  "teacher-performance",
  "personal-notes",
  /** Deleting a student registered by mistake, with everything linked to them, and restoring it. */
  "student-removal",
] as const;
export type Capability = (typeof CAPABILITIES)[number];

/**
 * A profile absent from a capability holds nothing of that class. TEACHER holds none: a teacher
 * reaches their own metrics through teacher-only procedures.
 */
export const ROLE_CAPABILITIES: Readonly<Record<StaffRole, readonly Capability[]>> = {
  SYSTEM_ADMIN: CAPABILITIES,
  ADMIN: CAPABILITIES,
  COORDINATOR: [CONTRACTS_RECEIVABLES],
  SECRETARY: [],
  TEACHER: [],
};

/** Profiles that reach the administrative area. Sign-in is decided separately, in `staff-access.ts`. */
export const ADMINISTRATIVE_ROLES: readonly StaffRole[] = [
  "SYSTEM_ADMIN",
  "ADMIN",
  "COORDINATOR",
  "SECRETARY",
];

/** Whether `role` holds `capability`. An unknown role holds nothing. */
export function hasCapability(role: StaffRole, capability: Capability): boolean {
  return ROLE_CAPABILITIES[role]?.includes(capability) ?? false;
}

/** Whether `role` holds every one of `capabilities`. */
export function hasCapabilities(role: StaffRole, capabilities: readonly Capability[]): boolean {
  return capabilities.every((capability) => hasCapability(role, capability));
}

/**
 * The clients that act for a signed-in person. The person grants, the client restricts: what a
 * request may see is the person's capabilities intersected with the client's scope.
 * - `app`: the web application, the whole API, everything the person may do.
 * - `chat`: the home-page chat. It reaches only the read catalog, never the rest of the API.
 * - `cli`: a future command-line client with a personal token; read catalog only, like `chat`.
 */
export const API_CLIENTS = ["app", "chat", "cli"] as const;
export type ApiClient = (typeof API_CLIENTS)[number];

/** New capabilities stay outside both catalog clients until explicitly granted here. */
const CATALOG_CLIENT_SCOPE = [
  "expenses",
  "revenue-totals",
  CONTRACTS_RECEIVABLES,
  "teacher-performance",
] as const satisfies readonly Capability[];

export const CLIENT_SCOPES = {
  app: CAPABILITIES,
  chat: CATALOG_CLIENT_SCOPE,
  cli: CATALOG_CLIENT_SCOPE,
} as const satisfies Record<ApiClient, readonly Capability[]>;

/**
 * Whether `role`, acting through `client`, holds every one of `capabilities`: the person must
 * hold each one and the client must carry it. An unknown client carries nothing.
 */
export function hasCapabilitiesThrough(
  role: StaffRole,
  { client, capabilities }: { client: ApiClient; capabilities: readonly Capability[] },
): boolean {
  const scope: readonly Capability[] = CLIENT_SCOPES[client] ?? [];
  return (
    hasCapabilities(role, capabilities) &&
    capabilities.every((capability) => scope.includes(capability))
  );
}

/** Whether `role` is an administrative profile. An unknown role is not. */
export function isAdministrativeRole(role: StaffRole): boolean {
  return ADMINISTRATIVE_ROLES.includes(role);
}

export const noteSubjects = {
  GENERAL: { label: "Geral", requires: [] },
  PEDAGOGICAL: { label: "Pedagógico", requires: [] },
  FINANCIAL: { label: "Financeiro", requires: [CONTRACTS_RECEIVABLES] },
  PERSONAL: { label: "Pessoal", requires: ["personal-notes"] },
} as const satisfies Record<string, { label: string; requires: readonly Capability[] }>;
export type NoteSubject = keyof typeof noteSubjects;
export function allowedSubjects(role: StaffRole): NoteSubject[] {
  if (!isAdministrativeRole(role)) return [];
  return (Object.keys(noteSubjects) as NoteSubject[]).filter((subject) =>
    hasCapabilities(role, noteSubjects[subject].requires),
  );
}
export function mayChangeNote(
  actor: { id: string; role: StaffRole },
  note: { authorId: string | null; subject: string },
): boolean {
  return (
    allowedSubjects(actor.role).some((subject) => subject === note.subject) &&
    (actor.id === note.authorId || actor.role === "ADMIN" || actor.role === "SYSTEM_ADMIN")
  );
}
