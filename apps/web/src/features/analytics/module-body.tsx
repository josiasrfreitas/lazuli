"use client";

import type { StaffRole } from "@lazuli/auth/roles";
import dynamic from "next/dynamic";
import type { ReactElement } from "react";

import type { Analytics } from "../finance-analytics/chart-shared";
import { CardBoard } from "./card-board";
import type { CardPeriod } from "./card-props";
import type { StoredLayout } from "./layout";
import { ModuleLoading } from "./module-loading";
import type { AnalyticsModule } from "./modules";

/*
 * The body of each module: the existing analytics page of that module, mounted whole, with the
 * module's card board passed in as its overview (drawn under the module's own controls, so the
 * cards follow the same period). Each body is a separate chunk: opening Pedagógico downloads no
 * finance chart.
 */

export type FinanceInitial = { data: Analytics; updatedAt: number } | undefined;

const PedagogicalAnalytics = dynamic(
  () => import("../pedagogical-analytics/page").then((module) => module.PedagogicalAnalytics),
  { loading: () => <ModuleLoading /> },
);
const FinanceAnalyticsPage = dynamic(
  () =>
    import("../finance-analytics/finance-analytics-page").then(
      (module) => module.FinanceAnalyticsPage,
    ),
  { loading: () => <ModuleLoading /> },
);
const OperationsPage = dynamic(
  () => import("../finance-analytics/operations-page").then((module) => module.OperationsPage),
  { loading: () => <ModuleLoading /> },
);

export function ModuleBody({
  module,
  role,
  today,
  layout,
  editing,
  onLayout,
  onStopEditing,
  initialFinance,
}: {
  module: AnalyticsModule;
  role: StaffRole;
  today: string;
  layout: StoredLayout | undefined;
  editing: boolean;
  onLayout: (layout: StoredLayout) => void;
  onStopEditing: () => void;
  initialFinance: FinanceInitial;
}): ReactElement {
  const overview = (period: CardPeriod): ReactElement => (
    <CardBoard
      editing={editing}
      layout={layout}
      module={module}
      onLayout={onLayout}
      onStopEditing={onStopEditing}
      period={period}
      role={role}
    />
  );
  if (module === "pedagogico") return <PedagogicalAnalytics embedded overview={overview} />;
  if (module === "financeiro")
    return (
      <FinanceAnalyticsPage
        embedded
        initial={initialFinance}
        overview={(year) => overview({ semester: null, year, today, demo: false })}
      />
    );
  return <OperationsPage embedded />;
}
