"use client";

import type { ReactElement } from "react";

import { useStaffAccess } from "~/lib/staff-access-context";

import { BlockGrid, BlockLoading, type BlockRow, type Placed } from "./blocks/block";
import {
  ACTIVE,
  AGES,
  CATEGORIES,
  CLASSES,
  DEBTORS,
  EXIT_REASONS,
  EXPENSES,
  GRADES,
  LEADS,
  LESSONS,
  OVERDUE,
  PLACES,
  PRESENCE,
  RECEIPTS,
  REENROLLMENT,
  RESULT,
  UPCOMING,
  type ShapedMeta,
} from "./blocks/metas";
import type { AnalyticsModule } from "./modules";

type Arriving = { weight?: BlockRow["weight"]; metas: readonly ShapedMeta[] };

/* The same lines as each section, block by block, so its code takes the place of its own shape. */
const SECTION: Record<AnalyticsModule, readonly Arriving[]> = {
  financeiro: [
    { weight: "lead", metas: [RECEIPTS, RESULT] },
    { metas: [EXPENSES, CATEGORIES] },
    { metas: [UPCOMING, OVERDUE, DEBTORS] },
  ],
  alunos: [
    { metas: [EXIT_REASONS] },
    { metas: [REENROLLMENT] },
    { weight: "lead", metas: [ACTIVE, AGES] },
  ],
  turmas: [{ metas: [PLACES] }, { metas: [CLASSES] }],
  captacao: [{ metas: [LEADS] }],
  aula: [{ metas: [LESSONS] }, { weight: "lead", metas: [PRESENCE, GRADES] }],
};
/** Amounts that do not exist for who may not read the school's expenses. */
const NEEDS_EXPENSES: ReadonlySet<ShapedMeta> = new Set([
  RECEIPTS,
  RESULT,
  EXPENSES,
  CATEGORIES,
  UPCOMING,
]);

const arriving = (meta: ShapedMeta): Placed => ({
  id: meta.id,
  card: <BlockLoading meta={meta} />,
  loading: true,
});

/** A section's code on its way: the section itself, every block in its own shape. */
export function ModuleLoading({ module }: { module: AnalyticsModule }): ReactElement {
  const expenses = useStaffAccess().can("expenses");
  return (
    <BlockGrid
      rows={SECTION[module].map(({ weight, metas }) => ({
        ...(weight ? { weight } : {}),
        blocks: metas.map((meta) =>
          expenses || !NEEDS_EXPENSES.has(meta) ? arriving(meta) : null,
        ),
      }))}
    />
  );
}
