"use client";

import { useState, type ReactElement } from "react";
import { CircleHelp } from "lucide-react";

import {
  Badge,
  Button,
  DetailFact,
  DetailFacts,
  DetailHeader,
  Dialog,
  DialogBackdrop,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPortal,
  DialogTitle,
  DialogTrigger,
  Popover,
  PopoverClose,
  PopoverContent,
  PopoverDescription,
  PopoverTitle,
  PopoverTrigger,
  Tabs,
  TabsList,
  TabsPanel,
  TabsTab,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  toastManager,
} from "@lazuli/ui";

import { DesignGroup, DesignSection } from "./section";

const CONTRACT_TABS = [
  { value: "ativos", label: "Ativos", panel: "18 contratos ativos." },
  { value: "atrasados", label: "Atrasados", panel: "3 contratos atrasados." },
  { value: "encerrados", label: "Encerrados", panel: "42 contratos encerrados." },
] as const;

function TabsSample({ variant }: { variant: "underline" | "segmented" }): ReactElement {
  return (
    <Tabs defaultValue="ativos" size="sm" variant={variant}>
      <TabsList
        aria-label={`Situação dos contratos (${variant === "underline" ? "sublinhada" : "segmentada"})`}
      >
        {CONTRACT_TABS.map((tab) => (
          <TabsTab key={tab.value} value={tab.value}>
            {tab.label}
          </TabsTab>
        ))}
        <TabsTab disabled value="cancelados">
          Cancelados
        </TabsTab>
      </TabsList>
      {CONTRACT_TABS.map((tab) => (
        <TabsPanel key={tab.value} value={tab.value}>
          <p className="pt-3 text-caption text-muted-foreground">{tab.panel}</p>
        </TabsPanel>
      ))}
    </Tabs>
  );
}

/**
 * DetailHeader always renders an h1. The sample is hidden from assistive technology and made
 * inert so the page keeps a single h1; its caption describes what it shows.
 */
function DetailHeaderSample(): ReactElement {
  return (
    <figure className="grid gap-2">
      <div aria-hidden="true" className="grid gap-4" inert>
        <DetailHeader
          metadata={<Badge variant="success">Ativo</Badge>}
          size="md"
          title="Ana Beatriz Nogueira"
        />
        <DetailHeader
          actions={<Button variant="secondary">Matricular aluno</Button>}
          metadata={<span>2026.2 · Regular · Presencial</span>}
          metadataPlacement="below"
          size="md"
          title="REG 14:00 · 5"
          variant="card"
        >
          <DetailFacts layout="columns">
            <DetailFact label="Curso">Teens Connect · Connect 1</DetailFact>
            <DetailFact label="Professor">Beatriz Albuquerque</DetailFact>
            <DetailFact label="Horários">Seg/Qua · 14:00–15:30</DetailFact>
            <DetailFact label="Alunos">12 / 25 de referência</DetailFact>
          </DetailFacts>
        </DetailHeader>
      </div>
      <figcaption className="text-caption text-muted-foreground">
        Exemplo visual: variantes plain (ficha de aluno) e card (turma). O título real é o h1 da
        ficha; aqui fica fora da árvore de acessibilidade para a página manter um só h1.
      </figcaption>
    </figure>
  );
}

function DialogSample(): ReactElement {
  return (
    <Dialog>
      <DialogTrigger render={<Button variant="secondary">Abrir diálogo</Button>} />
      <DialogPortal>
        <DialogBackdrop />
        <DialogContent closeLabel="Fechar diálogo">
          <DialogHeader>
            <DialogTitle>Diálogo de demonstração</DialogTitle>
            <DialogDescription>
              Superfície elevada, sombra grande e foco preso dentro do diálogo.
            </DialogDescription>
          </DialogHeader>
          <DialogBody>
            <p className="mt-4 text-caption">
              Nada aqui é gravado. Esc, o X ou Fechar devolvem o foco ao botão de abertura.
            </p>
          </DialogBody>
          <DialogFooter>
            <DialogClose render={<Button>Fechar</Button>} />
          </DialogFooter>
        </DialogContent>
      </DialogPortal>
    </Dialog>
  );
}

function PopoverSample(): ReactElement {
  return (
    <Popover>
      <PopoverTrigger render={<Button variant="secondary">Abrir popover</Button>} />
      <PopoverContent size="md">
        <div className="grid gap-3">
          <div className="grid gap-1">
            <PopoverTitle>Turma REG 14:00 · 5</PopoverTitle>
            <PopoverDescription>
              Seg/Qua · 14:00–15:30 · 12 de 25 vagas ocupadas.
            </PopoverDescription>
          </div>
          <div className="flex justify-end">
            <PopoverClose
              render={
                <Button size="sm" variant="ghost">
                  Fechar
                </Button>
              }
            />
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}

function TooltipSample(): ReactElement {
  const [open, setOpen] = useState(false);
  return (
    <div className="flex items-center gap-2">
      <Button aria-pressed={open} onClick={() => setOpen(!open)} variant="secondary">
        {open ? "Esconder dica" : "Mostrar dica"}
      </Button>
      <Tooltip onOpenChange={setOpen} open={open}>
        <TooltipTrigger
          aria-label="Ajuda sobre responsável financeiro"
          delay={0}
          render={
            <Button size="icon-sm" variant="ghost">
              <CircleHelp aria-hidden="true" />
            </Button>
          }
        />
        <TooltipContent>Pessoa responsável pelos pagamentos do aluno.</TooltipContent>
      </Tooltip>
    </div>
  );
}

function ToastSample(): ReactElement {
  return (
    <div className="flex flex-wrap gap-2">
      <Button
        onClick={() =>
          toastManager.add({
            title: "Aviso de demonstração",
            description: "Mensagem local: nada foi enviado nem gravado.",
            type: "job-success",
          })
        }
        variant="secondary"
      >
        Mostrar toast de sucesso
      </Button>
      <Button
        onClick={() =>
          toastManager.add({
            title: "Confira os dados antes de continuar.",
            type: "warning",
          })
        }
        variant="secondary"
      >
        Mostrar aviso
      </Button>
      <Button
        onClick={() =>
          toastManager.add({ title: "Não foi possível concluir a demonstração.", type: "error" })
        }
        variant="secondary"
      >
        Mostrar erro
      </Button>
    </div>
  );
}

export function OverlaysSection(): ReactElement {
  return (
    <DesignSection
      id="navegacao-e-camadas"
      title="Abas, cabeçalho de ficha e camadas"
      description="Abas, DetailHeader e as camadas flutuantes. Diálogo, popover, dica e toast abrem por botão; nada é gravado e nenhuma API é chamada."
    >
      <div className="grid gap-4 lg:grid-cols-2">
        <DesignGroup
          title="Abas sublinhadas"
          note="Fichas e páginas com seções; a última está desabilitada."
        >
          <TabsSample variant="underline" />
        </DesignGroup>
        <DesignGroup title="Abas segmentadas" note="Troca de visão dentro de um painel.">
          <TabsSample variant="segmented" />
        </DesignGroup>
      </div>
      <div className="grid gap-2">
        <h3 className="text-control font-semibold">Cabeçalho de ficha (DetailHeader)</h3>
        <DetailHeaderSample />
      </div>
      <DesignGroup
        title="Camadas flutuantes"
        note="Enter ou Espaço abre pelo teclado; Esc fecha e devolve o foco."
      >
        <div className="grid gap-4 md:grid-cols-2">
          <div className="grid content-start gap-2">
            <span className="text-micro font-semibold text-muted-foreground">
              Diálogo e popover
            </span>
            <div className="flex flex-wrap gap-2">
              <DialogSample />
              <PopoverSample />
            </div>
          </div>
          <div className="grid content-start gap-2">
            <span className="text-micro font-semibold text-muted-foreground">Dica</span>
            <TooltipSample />
          </div>
          <div className="grid content-start gap-2 md:col-span-2">
            <span className="text-micro font-semibold text-muted-foreground">Toast</span>
            <ToastSample />
          </div>
        </div>
      </DesignGroup>
    </DesignSection>
  );
}
