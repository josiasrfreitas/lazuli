"use client";

import dynamic from "next/dynamic";
import type { ComponentType, ReactElement } from "react";

import {
  ANALYTICS_CARDS,
  cardMeta,
  type AnalyticsCardId,
  type AnalyticsCardMeta,
} from "./card-catalog";
import { CardFrame, CardLoading } from "./card-frame";
import type { AnalyticsCardProps } from "./card-props";

/*
 * The cards of the Analytics page with the component that draws each one, for any feature that
 * shows a card (the module boards here; the Início pins). Every component loads on demand, so a
 * page that shows no card downloads none, and a hidden card makes no request.
 *
 *   <AnalyticsCard id="financeiro.parcelas" period={{ semester: null, year, today, demo: false }} />
 *
 * Who may see a card is `canSeeCard` / `analyticsCardsFor` in `card-catalog.ts`; the reads behind
 * a card enforce the same capabilities on the server.
 */

function loading(id: AnalyticsCardId): () => ReactElement {
  const meta = cardMeta(id)!;
  return function CardChunkLoading() {
    return (
      <CardFrame card={meta} period={null}>
        <CardLoading />
      </CardFrame>
    );
  };
}

const COMPONENTS: Record<AnalyticsCardId, ComponentType<AnalyticsCardProps>> = {
  "pedagogico.indicadores": dynamic(
    () => import("./cards/indicators-card").then((module) => module.IndicatorsCard),
    { loading: loading("pedagogico.indicadores") },
  ),
  "pedagogico.permanencia": dynamic(
    () => import("./cards/retention-card").then((module) => module.RetentionCard),
    { loading: loading("pedagogico.permanencia") },
  ),
  "pedagogico.espera": dynamic(
    () => import("./cards/demand-card").then((module) => module.DemandCard),
    { loading: loading("pedagogico.espera") },
  ),
  "pedagogico.composicao": dynamic(
    () => import("./cards/composition-card").then((module) => module.CompositionCard),
    { loading: loading("pedagogico.composicao") },
  ),
  "financeiro.posicao": dynamic(
    () => import("./cards/position-card").then((module) => module.PositionCard),
    { loading: loading("financeiro.posicao") },
  ),
  "financeiro.parcelas": dynamic(
    () => import("./cards/overdue-card").then((module) => module.OverdueCard),
    { loading: loading("financeiro.parcelas") },
  ),
};

export type AnalyticsCardDefinition = AnalyticsCardMeta & {
  Component: ComponentType<AnalyticsCardProps>;
};

/** Every card with its component, in the default order of each module. */
export const ANALYTICS_CARD_REGISTRY: readonly AnalyticsCardDefinition[] = ANALYTICS_CARDS.map(
  (card) => ({ ...card, Component: COMPONENTS[card.id] }),
);

/** Draws one card for a period and size (`normal` when the card offers it, else its own). */
export function AnalyticsCard({
  id,
  period,
  size,
}: { id: AnalyticsCardId } & Omit<AnalyticsCardProps, "size"> & {
    size?: AnalyticsCardProps["size"];
  }): ReactElement {
  const Component = COMPONENTS[id];
  const meta = cardMeta(id)!;
  const shown = size && meta.sizes.includes(size) ? size : meta.defaultSize;
  return <Component period={period} size={shown} />;
}

export { analyticsCardsFor } from "./card-catalog";
export type { AnalyticsCardId, AnalyticsCardMeta } from "./card-catalog";
export type { AnalyticsCardProps } from "./card-props";
