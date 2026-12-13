import { reachesAll } from "../trpc/rbac.js";
import { TRPCError } from "@trpc/server";

import { isSameDayInSaoPaulo } from "@lazuli/domain";

import type { StaffUser } from "../trpc/context.js";

/** Administrative profiles manage any attendance date; a teacher only the session's SP calendar day. */
export function assertAttendanceWriteWindow(input: {
  staffUser: StaffUser;
  sessionDate: Date;
  now: Date;
}): void {
  if (reachesAll(input.staffUser)) {
    return;
  }
  if (isSameDayInSaoPaulo({ targetDate: input.sessionDate, now: input.now })) {
    return;
  }
  throw new TRPCError({ code: "FORBIDDEN" });
}
