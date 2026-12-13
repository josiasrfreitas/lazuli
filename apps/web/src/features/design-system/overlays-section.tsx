"use client";
import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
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
  { value: "ativos", label: copyPt.activePlural, panel: copyPt.value18ActiveContracts },
  { value: "atrasados", label: copyPt.overduePlural, panel: copyPt.threeContractsBehindSchedule },
  { value: "encerrados", label: copyPt.closedPlural, panel: copyPt.value42ContractsClosed },
] as const;

function TabsSample({ variant }: { variant: "underline" | "segmented" }): ReactElement {
  return (
    <Tabs defaultValue="ativos" size="sm" variant={variant}>
      <TabsList
        aria-label={formatMessage(
          copyPt.formatContractStatus,
          variant === "underline" ? "sublinhada" : "segmentada",
        )}
      >
        {CONTRACT_TABS.map((tab) => (
          <TabsTab key={tab.value} value={tab.value}>
            {tab.label}
          </TabsTab>
        ))}
        <TabsTab disabled value="cancelados">
          {copyPt.cancelledPlural}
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
          metadata={<Badge variant="success">{copyPt.active}</Badge>}
          size="md"
          title={copyPt.anaBeatrizNogueira}
        />
        <DetailHeader
          actions={<Button variant="secondary">{copyPt.studentMatricular}</Button>}
          metadata={<span>{copyPt.value20262RegularInPerson}</span>}
          metadataPlacement="below"
          size="md"
          title={copyPt.reg14005}
          variant="card"
        >
          <DetailFacts layout="columns">
            <DetailFact label={copyPt.course}>{copyPt.teensConnectConnect1}</DetailFact>
            <DetailFact label={copyPt.teacher2}>{copyPt.beatrizAlbuquerque}</DetailFact>
            <DetailFact label={copyPt.timetables}>{copyPt.monWed14001530}</DetailFact>
            <DetailFact label={copyPt.students}>{copyPt.value1225Reference}</DetailFact>
          </DetailFacts>
        </DetailHeader>
      </div>
      <figcaption className="text-caption text-muted-foreground">
        {copyPt.visualExamplePlainVariantsStudentCardSingleH1}
      </figcaption>
    </figure>
  );
}

function DialogSample(): ReactElement {
  return (
    <Dialog>
      <DialogTrigger render={<Button variant="secondary">{copyPt.openDialog}</Button>} />
      <DialogPortal>
        <DialogBackdrop />
        <DialogContent closeLabel="Fechar diálogo">
          <DialogHeader>
            <DialogTitle>{copyPt.demonstrationDialogue}</DialogTitle>
            <DialogDescription>
              {copyPt.highSurfaceLargeShadowFocusTrappedWithinDialogue}
            </DialogDescription>
          </DialogHeader>
          <DialogBody>
            <p className="mt-4 text-caption">{copyPt.nothingIsSavedHerePressEscOrSelectX}</p>
          </DialogBody>
          <DialogFooter>
            <DialogClose render={<Button>{copyPt.close}</Button>} />
          </DialogFooter>
        </DialogContent>
      </DialogPortal>
    </Dialog>
  );
}

function PopoverSample(): ReactElement {
  return (
    <Popover>
      <PopoverTrigger render={<Button variant="secondary">{copyPt.openPopover}</Button>} />
      <PopoverContent size="md">
        <div className="grid gap-3">
          <div className="grid gap-1">
            <PopoverTitle>{copyPt.classReg14005}</PopoverTitle>
            <PopoverDescription>{copyPt.monWed1400153012Of25Seats}</PopoverDescription>
          </div>
          <div className="flex justify-end">
            <PopoverClose
              render={
                <Button size="sm" variant="ghost">
                  {copyPt.close}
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
      <Button onClick={() => setOpen(!open)} variant="secondary">
        {open ? copyPt.hideHint : copyPt.showHint}
      </Button>
      <Tooltip onOpenChange={setOpen} open={open}>
        <TooltipTrigger
          aria-label={copyPt.aidForFinancialController}
          delay={0}
          render={
            <Button size="icon-sm" variant="ghost">
              <CircleHelp aria-hidden="true" />
            </Button>
          }
        />
        <TooltipContent>{copyPt.guardianForStudentPayments}</TooltipContent>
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
            title: copyPt.demonstrationWarning,
            description: copyPt.localMessageNothingWasSentOrRecorded,
            type: "job-success",
          })
        }
        variant="secondary"
      >
        {copyPt.showSuccessToast}
      </Button>
      <Button
        onClick={() =>
          toastManager.add({
            title: copyPt.checkTheDataBeforeContinuing,
            type: "warning",
          })
        }
        variant="secondary"
      >
        {copyPt.showWarning}
      </Button>
      <Button
        onClick={() => toastManager.add({ title: copyPt.completeDemoFailed, type: "error" })}
        variant="secondary"
      >
        {copyPt.showError}
      </Button>
    </div>
  );
}

export function OverlaysSection(): ReactElement {
  return (
    <DesignSection
      id="navegacao-e-camadas"
      title={copyPt.tabsPlugHeaderAndLayers}
      description={copyPt.tabsDetailheaderFloatingLayersDialoguePopoverNoApiCalled}
    >
      <div className="grid gap-4 lg:grid-cols-2">
        <DesignGroup
          title={copyPt.highlightedTabs}
          note="Fichas e páginas com seções; a última está desabilitada."
        >
          <TabsSample variant="underline" />
        </DesignGroup>
        <DesignGroup title={copyPt.segmentedTabs} note="Troca de visão dentro de um painel.">
          <TabsSample variant="segmented" />
        </DesignGroup>
      </div>
      <div className="grid gap-2">
        <h3 className="text-control font-semibold">{copyPt.dataSheetHeaderDetailheader}</h3>
        <DetailHeaderSample />
      </div>
      <DesignGroup
        title={copyPt.floatingLayers}
        note="Enter ou Espaço abre pelo teclado; Esc fecha e devolve o foco."
      >
        <div className="grid gap-4 md:grid-cols-2">
          <div className="grid content-start gap-2">
            <span className="text-micro font-semibold text-muted-foreground">
              {copyPt.dialogueAndPopover}
            </span>
            <div className="flex flex-wrap gap-2">
              <DialogSample />
              <PopoverSample />
            </div>
          </div>
          <div className="grid content-start gap-2">
            <span className="text-micro font-semibold text-muted-foreground">{copyPt.tip}</span>
            <TooltipSample />
          </div>
          <div className="grid content-start gap-2 md:col-span-2">
            <span className="text-micro font-semibold text-muted-foreground">{copyPt.toast}</span>
            <ToastSample />
          </div>
        </div>
      </DesignGroup>
    </DesignSection>
  );
}
