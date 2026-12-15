"use client";

import type { StaffRole } from "@lazuli/auth/roles";
import dynamic from "next/dynamic";
import type { ReactElement } from "react";

import type { PeriodMonths } from "./blocks/money-model";
import { CardBoard } from "./card-board";
import type { CardPeriod } from "./card-props";
import type { StoredLayout } from "./layout";
import { ModuleLoading } from "./module-loading";
import type { AnalyticsModule } from "./modules";

/*
 * The body of each module: the existing analytics page of that module, mounted whole, with the
 * module's card board passed in as its overview (drawn under the module's own controls, so the
 * cards follow the same period). Dinheiro is the first one made of fixed blocks (`blocks/`). Each
 * body is a separate chunk: opening Pedagógico downloads no finance chart.
 */

const PedagogicalAnalytics = dynamic(
  () => import("../pedagogical-analytics/page").then((module) => module.PedagogicalAnalytics),
  { loading: () => <ModuleLoading /> },
);
const MoneySection = dynamic(
  () => import("./blocks/money-section").then((module) => module.MoneySection),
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
  period,
}: {
  module: AnalyticsModule;
  role: StaffRole;
  today: string;
  layout: StoredLayout | undefined;
  editing: boolean;
  onLayout: (layout: StoredLayout) => void;
  onStopEditing: () => void;
  /** The months the money charts cover, from the control at the top of the page. */
  period: PeriodMonths;
}): ReactElement {
  const overview = (shown: CardPeriod): ReactElement => (
    <CardBoard
      editing={editing}
      layout={layout}
      module={module}
      onLayout={onLayout}
      onStopEditing={onStopEditing}
      period={shown}
      role={role}
    />
  );
  if (module === "pedagogico") return <PedagogicalAnalytics embedded overview={overview} />;
  if (module === "financeiro") return <MoneySection period={period} today={today} />;
  return <OperationsPage embedded />;
}
