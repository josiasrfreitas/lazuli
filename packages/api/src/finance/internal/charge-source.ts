import type { Order } from "@lazuli/db";
import type { ChargeSource } from "@lazuli/validators";

const UNNAMED_CHARGE = "Outra cobrança";

/** An OTHER charge always has a name to show; older ones were saved without a description. */
export function chargeDescription({
  kind,
  description,
}: Pick<Order, "kind" | "description">): string | null {
  return description ?? (kind === "OTHER" ? UNNAMED_CHARGE : null);
}

export function chargeSource({
  contractId,
  commandId,
}: Pick<Order, "contractId" | "commandId">): ChargeSource {
  if (!contractId) return "STANDALONE";
  return commandId ? "LINKED" : "CONTRACT";
}
