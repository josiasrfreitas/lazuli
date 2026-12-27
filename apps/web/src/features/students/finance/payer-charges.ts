"use client";
import { useMemo } from "react";
import type { LedgerFacts } from "@lazuli/domain/student-ledger";
import type { PayerOpenCharge } from "@lazuli/validators";
import { trpc } from "~/lib/trpc";
import { useLedger } from "./store";

const FRESH_MS = 30_000;
const NONE: PayerOpenCharge[] = [];

/** Open charges of the other students the same person pays for. */
export function usePayerCharges(): { rows: PayerOpenCharge[]; books: LedgerFacts[] } {
  const { studentId, details } = useLedger();
  const payerId = details.payer?.id ?? "";
  const { data } = trpc.finance.payerOpenCharges.useQuery(
    { studentId, payerId },
    { enabled: payerId !== "", staleTime: FRESH_MS },
  );
  const rows = data ?? NONE;
  const books = useMemo(
    () =>
      rows.map(({ charge, enrollment, timeline }) => ({
        charges: [charge],
        enrollments: enrollment ? [enrollment] : [],
        timelines: { [charge.id]: timeline },
      })),
    [rows],
  );
  return { rows, books };
}
