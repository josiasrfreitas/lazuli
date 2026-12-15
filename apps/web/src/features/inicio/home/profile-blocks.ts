import { hasCapability } from "@lazuli/auth/capabilities";
import type { StaffRole } from "@lazuli/auth/roles";

/** Whether the role reads the school's totals of money: receipts and expenses. */
export const readsSchoolMoney = (role: StaffRole): boolean =>
  hasCapability(role, "revenue-totals") && hasCapability(role, "expenses");
