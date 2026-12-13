"use client";
import copyPt from "../../i18n/pt";
import type { ReactElement } from "react";
import { ExternalLink } from "lucide-react";

import { PageFrame } from "~/components/page-frame/page-frame";

import { ActionsSection } from "./actions-section";
import { FieldsSection } from "./fields-section";
import { FoundationsSection } from "./foundations-section";
import { OverlaysSection } from "./overlays-section";
import { PaletteSection } from "./palette-section";
import { TableSection } from "./table-section";

/** Pre-redesign screen inventory: its gallery is posted in the comments of PR #341. */
const INVENTORY_URL = "https://github.com/josiasrfreitas/lazuli/pull/341";

const SECTIONS = [
  { id: "cores", label: copyPt.colors },
  { id: "fundamentos", label: copyPt.typographyShapeAndFocus },
  { id: "acoes", label: copyPt.buttonsSealsAndAvatar },
  { id: "campos", label: copyPt.fields },
  { id: "tabelas", label: copyPt.tablesFiltersAndPagination },
  { id: "navegacao-e-camadas", label: copyPt.tabsHeaderAndLayers },
] as const;

export function DesignSystemPage(): ReactElement {
  return (
    <PageFrame
      context="Pedra · fundamentos e componentes de @lazuli/ui nos estados reais"
      title={copyPt.designSystem}
    >
      <div className="grid w-full max-w-7xl gap-10 pb-10">
        <div className="grid gap-3">
          <p className="max-w-3xl text-body">
            {copyPt.liveStoneReferenceSamplesReadCssOutLightDark}
          </p>
          <p className="max-w-3xl text-caption text-muted-foreground">
            {copyPt.the}{" "}
            <a
              className="inline-flex items-center gap-1 font-medium text-interactive underline underline-offset-4"
              href={INVENTORY_URL}
              rel="noreferrer"
              target="_blank"
            >
              {copyPt.screenInventory}
              <ExternalLink aria-hidden="true" className="size-3.5" />
              <span className="sr-only">{copyPt.parentheticalOpensInNewTab}</span>
            </a>{" "}
            {copyPt.collectsScreenshotsOfTheSystemBeforeTheRedesignGrouped}
          </p>
          <nav aria-label={copyPt.designSystemSections}>
            <ul className="flex flex-wrap gap-x-4 gap-y-1 text-caption">
              {SECTIONS.map((section) => (
                <li key={section.id}>
                  <a
                    className="text-interactive underline-offset-4 hover:underline"
                    href={`#${section.id}`}
                  >
                    {section.label}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
        </div>
        <PaletteSection />
        <FoundationsSection />
        <ActionsSection />
        <FieldsSection />
        <TableSection />
        <OverlaysSection />
      </div>
    </PageFrame>
  );
}
