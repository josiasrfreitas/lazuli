import { saoPauloDateOnly } from "@lazuli/domain";
import { civilDateSchema } from "@lazuli/validators";

export function sessionGenerationStartDay(
  now: Date,
  configuredStart = process.env.SESSIONS_GENERATE_FROM_DATE,
): Date {
  const today = saoPauloDateOnly(now);
  const start = configuredStart ? civilDateSchema.parse(configuredStart) : today;
  return new Date(start > today ? start : today);
}
