import { TRPCError } from "@trpc/server";
import type { TransactionClient } from "@lazuli/db";
import { adminProcedure } from "../../trpc/init.js";
import type { Context, StaffUser } from "../../trpc/context.js";
import type { OrganizationContext } from "../data.js";
export const app = adminProcedure.use(({ ctx, next }) => {
  if ((ctx.client ?? "app") !== "app" || (ctx.staffUser.client ?? "app") !== "app")
    throw new TRPCError({ code: "FORBIDDEN" });
  return next();
});
type Actor = Context & { staffUser: StaffUser };
export function transaction<T>(
  ctx: Actor,
  { run, read = false }: { run: (context: OrganizationContext) => Promise<T>; read?: boolean },
): Promise<T> {
  return ctx.db.$transaction(
    (database: TransactionClient) =>
      run({ database, staffUser: ctx.staffUser, now: ctx.now ?? new Date() }),
    { timeout: 30_000, ...(read ? { isolationLevel: "RepeatableRead" as const } : {}) },
  );
}
