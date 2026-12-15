"use client";

import dynamic from "next/dynamic";
import type { ReactElement } from "react";

import type { PeriodMonths } from "./blocks/money-model";
import { ModuleLoading } from "./module-loading";
import type { AnalyticsModule } from "./modules";

/* The body of each section, a separate chunk: Turmas e vagas downloads no money chart. */

const MoneySection = dynamic(
  () => import("./blocks/money-section").then((module) => module.MoneySection),
  { loading: () => <ModuleLoading module="financeiro" /> },
);
const StudentsSection = dynamic(
  () => import("./blocks/people-sections").then((module) => module.StudentsSection),
  { loading: () => <ModuleLoading module="alunos" /> },
);
const PlacesSection = dynamic(
  () => import("./blocks/people-sections").then((module) => module.PlacesSection),
  { loading: () => <ModuleLoading module="turmas" /> },
);
const LeadsSection = dynamic(
  () => import("./blocks/people-sections").then((module) => module.LeadsSection),
  { loading: () => <ModuleLoading module="captacao" /> },
);
const ClassroomSection = dynamic(
  () => import("./blocks/people-sections").then((module) => module.ClassroomSection),
  { loading: () => <ModuleLoading module="aula" /> },
);

export function ModuleBody({
  module,
  today,
  period,
}: {
  module: AnalyticsModule;
  today: string;
  /** The months the money charts cover, from the control at the top of the page. */
  period: PeriodMonths;
}): ReactElement {
  if (module === "financeiro") return <MoneySection period={period} today={today} />;
  if (module === "alunos") return <StudentsSection />;
  if (module === "turmas") return <PlacesSection />;
  if (module === "captacao") return <LeadsSection />;
  return <ClassroomSection today={today} />;
}
