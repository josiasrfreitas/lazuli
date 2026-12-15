"use client";
import type { ReactElement } from "react";
import { CalendarDays, SlidersHorizontal } from "lucide-react";
import { parseAsBoolean, parseAsStringLiteral, useQueryState } from "nuqs";
import {
  Avatar,
  Badge,
  Button,
  DetailHeader,
  InlineSkeleton,
  Popover,
  PopoverContent,
  PopoverTrigger,
  SegmentedControl,
  SegmentedControlItem,
  Switch,
  TabsPanel,
} from "@lazuli/ui";
import { RecordTabs } from "~/components/record-tabs";
import { useSectionCarousel } from "~/lib/use-section-carousel";
import {
  SCENARIO_IDS,
  SCENARIOS,
  PEDAGOGY_DIRECTION_IDS,
  PEDAGOGY_DIRECTIONS,
  SECTIONS,
  studentFor,
  type Scenario,
  type Section,
} from "./model";
import { ContractDialog } from "./contract-dialog";
import { FinanceSection } from "./finance-section";
import { PedagogySection } from "./pedagogy-section";
import { CONTRACT_TRIGGER_ID, StudentRail } from "./rail";
import { StandIn } from "./sections";
import styles from "./ficha.module.css";

const sectionQuery = parseAsStringLiteral(SECTIONS).withDefault("financeiro");
const pedagogyQuery = parseAsStringLiteral(PEDAGOGY_DIRECTION_IDS).withDefault("1");
const pptQuery = parseAsBoolean.withDefault(false);
const scenarioQuery = parseAsStringLiteral(SCENARIO_IDS).withDefault("normal");

/** On touch the rail opens on focus-within: focusing it would cover the page again. */
function returnFocus(closeType: string): HTMLElement | null {
  return document.querySelector<HTMLElement>(
    closeType === "touch" ? '[data-slot="tabs-panel"]' : `#${CONTRACT_TRIGGER_ID}`,
  );
}

export function StudentRecordWorkshop(): ReactElement {
  const [scenario] = useQueryState("cenario", scenarioQuery);
  const [ppt] = useQueryState("ppt", pptQuery);
  const [bar] = useQueryState("barra", parseAsBoolean.withDefault(true));
  const [details, setDetails] = useQueryState("detalhesContrato");
  const { section, navigate, sections } = useSections(scenario, ppt);
  const allowed = scenario !== "sem-permissao";
  return (
    <div data-page-scroll="internal" className={styles.scrollport}>
      <div className={styles.pageBody}>
        <div className={styles.sections}>
          <RecordTabs
            orientation="vertical"
            value={section}
            onValueChange={(value) => {
              const next = SECTIONS.find((item) => item === value);
              if (next) navigate(next);
            }}
          >
            <div className={styles.header}>
              <RecordHeader scenario={scenario} />
            </div>
            <StudentRail
              sections={sections}
              uploading={scenario === "envio"}
              onContract={allowed ? () => void setDetails("1") : undefined}
            />
            <TabsPanel key={section} value={section}>
              <div className={styles.tabContent}>
                <SectionContent key={scenario} {...{ section, scenario, ppt }} />
              </div>
            </TabsPanel>
          </RecordTabs>
        </div>
      </div>
      <ContractDialog
        open={details === "1" && allowed}
        scenario={scenario}
        finalFocus={returnFocus}
        onClose={() => void setDetails(null)}
        onFinance={() => {
          void setDetails(null);
          navigate("financeiro");
        }}
      />
      {bar && <WorkshopBar section={section} />}
    </div>
  );
}

function SectionContent({
  section,
  scenario,
  ppt,
}: {
  section: Section;
  scenario: Scenario;
  ppt: boolean;
}): ReactElement {
  const [material] = useQueryState("material");
  const [pedagogy] = useQueryState("pedagogico", pedagogyQuery);
  if (section === "financeiro")
    return <FinanceSection scenario={scenario} focusBooks={material === "1"} />;
  if (section === "pedagogico")
    return <PedagogySection direction={pedagogy} {...{ scenario, ppt }} />;
  return <StandIn section={section} scenario={scenario} />;
}

function useSections(
  scenario: Scenario,
  ppt: boolean,
): { section: Section; navigate: (next: Section) => void; sections: ReadonlySet<Section> } {
  const [linked, setSection] = useQueryState("secao", sectionQuery);
  const switchSection = useSectionCarousel({ order: SECTIONS, scope: "recordCarousel" });
  const sections = new Set(
    SECTIONS.filter(
      (item) =>
        (item !== "planejamento" || ppt) && (item !== "financeiro" || scenario !== "sem-permissao"),
    ),
  );
  let section: Section = sections.has(linked) ? linked : "visao-geral";
  if (scenario === "envio") section = "cadastro";
  return {
    section,
    sections,
    navigate: (next) => switchSection(section, { next, update: () => void setSection(next) }),
  };
}

function RecordHeader({ scenario }: { scenario: Scenario }): ReactElement {
  const loading = scenario === "carregando";
  const student = studentFor(scenario);
  return (
    <DetailHeader
      size="sm"
      title={
        loading ? <InlineSkeleton shape="block" className="h-7 w-48 sm:w-64" /> : student.shortName
      }
      leading={loading ? <InlineSkeleton className="size-8" /> : <Avatar name={student.fullName} />}
      metadata={
        <>
          {loading ? (
            <InlineSkeleton shape="block" className="h-5 w-12" />
          ) : (
            <Badge variant="success">Ativo</Badge>
          )}
          <Button size="sm" disabled={loading}>
            <CalendarDays aria-hidden="true" /> Agenda
          </Button>
        </>
      }
    />
  );
}

function WorkshopBar({ section }: { section: Section }): ReactElement {
  return (
    <div className={styles.bar} role="region" aria-label="Controles do protótipo">
      {section === "pedagogico" && <PedagogyChoice />}
      <ScenarioSettings />
    </div>
  );
}

function PedagogyChoice(): ReactElement {
  const [current, setCurrent] = useQueryState("pedagogico", pedagogyQuery);
  return (
    <>
      <SegmentedControl
        size="sm"
        aria-label="Direção do Pedagógico"
        value={current}
        onValueChange={(value) => {
          const next = PEDAGOGY_DIRECTION_IDS.find((id) => id === value);
          if (next) void setCurrent(next);
        }}
      >
        {PEDAGOGY_DIRECTIONS.map((item) => (
          <SegmentedControlItem key={item.id} value={item.id}>
            {item.title}
          </SegmentedControlItem>
        ))}
      </SegmentedControl>
      <p>{PEDAGOGY_DIRECTIONS.find((item) => item.id === current)?.note}</p>
    </>
  );
}

function ScenarioSettings(): ReactElement {
  const [scenario, setScenario] = useQueryState("cenario", scenarioQuery);
  const [ppt, setPpt] = useQueryState("ppt", pptQuery);
  return (
    <Popover>
      <PopoverTrigger render={<Button size="sm" variant="ghost" />}>
        <SlidersHorizontal aria-hidden="true" /> Cenário
      </PopoverTrigger>
      <PopoverContent side="top" align="end">
        <div className={styles.settings}>
          <div className={styles.scenarios} role="group" aria-label="Estado da ficha">
            {SCENARIOS.map((item) => (
              <Button
                key={item.id}
                size="sm"
                variant={scenario === item.id ? "secondary" : "ghost"}
                aria-pressed={scenario === item.id}
                onClick={() => void setScenario(item.id)}
              >
                {item.label}
              </Button>
            ))}
          </div>
          <label>
            Aluno com PPT (cinco abas)
            <Switch checked={ppt} onCheckedChange={(next) => void setPpt(next)} />
          </label>
        </div>
      </PopoverContent>
    </Popover>
  );
}
