import type { StaffRole } from "./staff-access.js";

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
  "contracts-receivables",
  /** Collaborator and teacher registration data, and administering those records. */
  "staff-records",
  /** Any metric that exposes or ranks an individual teacher. A teacher's own view is scope. */
  "teacher-performance",
] as const;
export type Capability = (typeof CAPABILITIES)[number];

/**
 * A profile absent from a capability holds nothing of that class. TEACHER holds none: a teacher
 * reaches their own metrics through teacher-only procedures.
 */
export const ROLE_CAPABILITIES: Readonly<Record<StaffRole, readonly Capability[]>> = {
  SYSTEM_ADMIN: CAPABILITIES,
  ADMIN: CAPABILITIES,
  COORDINATOR: ["contracts-receivables"],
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

/**
 * The capabilities each client may carry. In its first version the chat never carries
 * collaborator and teacher registration data, whoever the person is.
 */
const CATALOG_CLIENT_SCOPE: readonly Capability[] = CAPABILITIES.filter(
  (capability) => capability !== "staff-records",
);
export const CLIENT_SCOPES: Readonly<Record<ApiClient, readonly Capability[]>> = {
  app: CAPABILITIES,
  chat: CATALOG_CLIENT_SCOPE,
  cli: CATALOG_CLIENT_SCOPE,
};

/**
 * Whether `role`, acting through `client`, holds every one of `capabilities`: the person must
 * hold each one and the client must carry it. An unknown client carries nothing.
 */
export function hasCapabilitiesThrough(
  role: StaffRole,
  { client, capabilities }: { client: ApiClient; capabilities: readonly Capability[] },
): boolean {
  const scope = CLIENT_SCOPES[client] ?? [];
  return (
    hasCapabilities(role, capabilities) &&
    capabilities.every((capability) => scope.includes(capability))
  );
}

/** Whether `role` is an administrative profile. An unknown role is not. */
export function isAdministrativeRole(role: StaffRole): boolean {
  return ADMINISTRATIVE_ROLES.includes(role);
}
