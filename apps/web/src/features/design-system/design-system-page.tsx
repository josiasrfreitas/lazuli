"use client";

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
  { id: "cores", label: "Cores" },
  { id: "fundamentos", label: "Tipografia, forma e foco" },
  { id: "acoes", label: "Botões, selos e avatar" },
  { id: "campos", label: "Campos" },
  { id: "tabelas", label: "Tabelas, filtros e paginação" },
  { id: "navegacao-e-camadas", label: "Abas, cabeçalho e camadas" },
] as const;

export function DesignSystemPage(): ReactElement {
  return (
    <PageFrame
      context="Pedra · fundamentos e componentes de @lazuli/ui nos estados reais"
      title="Design system"
    >
      <div className="grid w-full max-w-7xl gap-10 pb-10">
        <div className="grid gap-3">
          <p className="max-w-3xl text-body">
            Referência viva da Pedra: as amostras leem os tokens em CSS e mostram o valor que o
            navegador calcula no tema atual. Os componentes são os mesmos das telas; os exemplos
            desta página usam dados fictícios e não gravam nada. Use o alternador de tema para
            conferir claro e escuro.
          </p>
          <p className="max-w-3xl text-caption text-muted-foreground">
            O{" "}
            <a
              className="inline-flex items-center gap-1 font-medium text-interactive underline underline-offset-4"
              href={INVENTORY_URL}
              rel="noreferrer"
              target="_blank"
            >
              inventário de telas
              <ExternalLink aria-hidden="true" className="size-3.5" />
              <span className="sr-only">(abre em nova aba)</span>
            </a>{" "}
            reúne as capturas do sistema antes do redesign, por módulo e estado, nos comentários do
            PR #341.
          </p>
          <nav aria-label="Seções do design system">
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
