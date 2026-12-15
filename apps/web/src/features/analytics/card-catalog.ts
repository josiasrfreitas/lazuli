import copyPt from "../../i18n/pt";
import { hasCapabilities, isAdministrativeRole, type Capability } from "@lazuli/auth/capabilities";
import type { StaffRole } from "@lazuli/auth/roles";

import type { AnalyticsModule } from "./modules";

/*
 * The cards a module of the Analytics page offers above its detailed analysis (issue #365): what
 * the person may show, hide, reorder and widen. This file is metadata only, so tests and other
 * features (the Início pins) can read it without loading a chart; `registry.tsx` adds the
 * component that draws each card.
 *
 * Every card reads a procedure the application already showed, so its numbers are the existing
 * screens' numbers. The spreadsheet of a card runs the catalog item that mirrors that procedure
 * (provenance `mirrors`, held by the catalog parity tests), with the same period and cut.
 */

export const CARD_SIZES = ["normal", "wide"] as const;
export type CardSize = (typeof CARD_SIZES)[number];

export type AnalyticsCardId =
  | "pedagogico.indicadores"
  | "pedagogico.permanencia"
  | "pedagogico.espera"
  | "pedagogico.composicao"
  | "financeiro.posicao"
  | "financeiro.parcelas";

export type AnalyticsCardMeta = {
  id: AnalyticsCardId;
  module: AnalyticsModule;
  title: string;
  /** One line on what is counted, under the title and in the personalisation list. */
  description: string;
  /** Capabilities the person must hold on top of opening the module (the procedure's gate). */
  requires: readonly Capability[];
  /** Sizes the person may choose; one size means no size control. */
  sizes: readonly CardSize[];
  defaultSize: CardSize;
  /** Shown before the person personalises; the rest wait in the list of hidden cards. */
  defaultVisible: boolean;
  /** What the card's numbers follow: the module's semester, or today's position. */
  follows: "semester" | "today";
};

export const ANALYTICS_CARDS: readonly AnalyticsCardMeta[] = [
  {
    id: "pedagogico.indicadores",
    module: "pedagogico",
    title: copyPt.analyticsCardIndicatorsTitle,
    description: copyPt.analyticsCardIndicatorsDescription,
    requires: [],
    sizes: ["wide"],
    defaultSize: "wide",
    defaultVisible: true,
    follows: "semester",
  },
  {
    id: "pedagogico.permanencia",
    module: "pedagogico",
    title: copyPt.retention,
    description: copyPt.analyticsCardRetentionDescription,
    requires: [],
    sizes: ["normal", "wide"],
    defaultSize: "normal",
    defaultVisible: true,
    follows: "semester",
  },
  {
    id: "pedagogico.espera",
    module: "pedagogico",
    title: copyPt.waitAndPpt,
    description: copyPt.analyticsCardDemandDescription,
    requires: [],
    sizes: ["normal", "wide"],
    defaultSize: "normal",
    defaultVisible: true,
    follows: "semester",
  },
  {
    id: "pedagogico.composicao",
    module: "pedagogico",
    title: copyPt.scoreComposition,
    description: copyPt.analyticsCardScoreDescription,
    requires: [],
    sizes: ["normal", "wide"],
    defaultSize: "wide",
    defaultVisible: false,
    follows: "semester",
  },
  {
    id: "financeiro.posicao",
    module: "financeiro",
    title: copyPt.analyticsReceivablesOverview,
    description: copyPt.analyticsCardPositionDescription,
    requires: ["revenue-totals"],
    sizes: ["normal", "wide"],
    defaultSize: "normal",
    defaultVisible: true,
    follows: "today",
  },
  {
    id: "financeiro.parcelas",
    module: "financeiro",
    title: copyPt.analyticsOldestOverdueInstallments,
    description: copyPt.analyticsCardOverdueDescription,
    requires: ["contracts-receivables"],
    sizes: ["normal", "wide"],
    defaultSize: "normal",
    defaultVisible: true,
    follows: "today",
  },
];

/**
 * Whether `role` may see the card: what its procedure requires, and nothing about the section it
 * came from, so a card stays on the Início of a person who may not open that section.
 */
export function canSeeCard(role: StaffRole, card: AnalyticsCardMeta): boolean {
  return isAdministrativeRole(role) && hasCapabilities(role, card.requires);
}

/** The cards of `module` that `role` may see, in the default order. */
export function analyticsCardsFor(role: StaffRole, module: AnalyticsModule): AnalyticsCardMeta[] {
  return ANALYTICS_CARDS.filter((card) => card.module === module && canSeeCard(role, card));
}

export function cardMeta(id: string): AnalyticsCardMeta | undefined {
  return ANALYTICS_CARDS.find((card) => card.id === id);
}
