import { STAFF_ROLE_COOKIE, type StaffRole } from "@lazuli/auth/roles";

import { localPage } from "./local-page";

const SECONDS_PER_MINUTE = 60;
const MINUTES_PER_HOUR = 60;
const HOURS_PER_DAY = 24;
const ROLE_COOKIE_LIFETIME_DAYS = 30;

const ROLE_COOKIE_MAX_AGE =
  SECONDS_PER_MINUTE * MINUTES_PER_HOUR * HOURS_PER_DAY * ROLE_COOKIE_LIFETIME_DAYS;

export function experienceHome(role: StaffRole): string {
  return role === "TEACHER" ? "/professor" : "/alunos";
}

/** An automatic profile switch must return to a local page, never another site. */
export function experienceDestination(value: string | null | undefined, role: StaffRole): string {
  return localPage(value) ?? experienceHome(role);
}

export function experienceActivationHref(role: StaffRole, destination: string): string {
  const params = new URLSearchParams({
    perfil: role,
    retorno: experienceDestination(destination, role),
  });
  return `/perfil?${params}`;
}

/** A full navigation discards cached data and the previous experience's shell. */
export function activateExperience(role: StaffRole, destination: string): void {
  document.cookie = `${STAFF_ROLE_COOKIE}=${role}; Path=/; Max-Age=${ROLE_COOKIE_MAX_AGE}; SameSite=Lax${location.protocol === "https:" ? "; Secure" : ""}`;
  globalThis.location.replace(experienceDestination(destination, role));
}
