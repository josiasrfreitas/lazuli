"use client";
import type { ContractMaterialInput } from "@lazuli/validators";
import type { SetupMaterial } from "./contract-setup-material";

type Prices = NonNullable<SetupMaterial["prices"]["data"]>;
type Stage = NonNullable<SetupMaterial["stages"]["data"]>[number];

export function initialBookTerms(stage: Stage, prices: Prices): ContractMaterialInput {
  const child = stage.track.ageGroup === "CHILD";
  const unit = child ? prices.child : prices.adult;
  return {
    stageIds: [stage.id],
    category: child ? "CHILD" : "ADULT",
    payment: "CASH",
    installmentCount: 1,
    quoteVersion: unit.version,
    expectedTotalCents: unit.cashCents,
    receivedMethod: "",
  };
}
