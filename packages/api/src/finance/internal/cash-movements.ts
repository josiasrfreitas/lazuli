import { Prisma } from "@lazuli/db/prisma";

// Finance dashboard dates: a cancellation corrects the original entry, a refund moves cash later.
export const cashMovements = Prisma.sql`
  select id payment_id, null::uuid reversal_id, date as day, amount_cents cents, method
  from "PaymentEntry" where deleted_at is null
  union all
  select p.id, r.id, case when r.kind='CANCELLATION' then p.date else r.occurred_on end, -r.amount_cents, p.method
  from payment_reversals r join "PaymentEntry" p on p.id=r.payment_entry_id
  where r.deleted_at is null and p.deleted_at is null
`;
