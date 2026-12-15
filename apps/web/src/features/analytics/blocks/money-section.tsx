"use client";

import type { ReactElement } from "react";

import { useStaffAccess } from "~/lib/staff-access-context";

import { BlockGrid } from "./block";
import {
  useCategoriesBlock,
  useDebtorsBlock,
  useOverdueBlock,
  usePayablesBlock,
  useSuppliersBlock,
} from "./balance-blocks";
import { expensesBlock, receiptsBlock, resultBlock } from "./money-blocks";
import { rollingMonths, type PeriodMonths } from "./money-model";
import { useMoneySeries } from "./use-money";

/**
 * Dinheiro, the first section of Analytics: what came in, what is left, where it goes, what is to
 * be paid and who owes. Every block follows the one period of the page, or says "hoje".
 */
export function MoneySection({
  today,
  period,
}: {
  today: string;
  period: PeriodMonths;
}): ReactElement {
  const expenses = useStaffAccess().can("expenses");
  const months = rollingMonths(today, period);
  const range = { from: months[0]!, to: months.at(-1)! };
  const money = useMoneySeries(period, expenses);
  const categories = useCategoriesBlock(range, expenses);
  const suppliers = useSuppliersBlock(range, expenses);
  const payables = usePayablesBlock(today, expenses);
  const overdue = useOverdueBlock(today, { enabled: true });
  const debts = useDebtorsBlock(today, true);
  return (
    <BlockGrid
      blocks={[
        receiptsBlock(money),
        resultBlock(money),
        expensesBlock(money),
        categories,
        suppliers,
        payables,
        overdue,
        debts,
      ]}
    />
  );
}
