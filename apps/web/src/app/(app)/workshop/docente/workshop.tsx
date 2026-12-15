"use client";
import type { ReactElement } from "react";
import {
  BookOpen,
  CalendarDays,
  ChartNoAxesColumn,
  LayoutDashboard,
  MoreHorizontal,
  Pencil,
  SlidersHorizontal,
  UserRound,
  Users,
} from "lucide-react";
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
  TabsList,
  TabsPanel,
  TabsTab,
} from "@lazuli/ui";
import { RecordTabs } from "~/components/record-tabs";
import rail from "~/components/record-tabs-rail.module.css";
import { useSectionCarousel } from "~/lib/use-section-carousel";
import { summaryOf } from "./analytics";
import { DirectionA } from "./direction-a";
import { DirectionB } from "./direction-b";
import { DirectionC } from "./direction-c";
import { teacherFor } from "./fixtures";
import { hours, plural } from "./format";
import {
  DIRECTION_LABELS,
  DIRECTION_SECTIONS,
  DIRECTIONS,
  SCENARIO_IDS,
  SCENARIOS,
  SECTIONS,
  type Direction,
  type Section,
  type Teacher,
} from "./model";
import { RegistrationStandIn } from "./registration";
import styles from "./docente.module.css";

const directionQuery = parseAsStringLiteral(DIRECTIONS).withDefault("a");
const scenarioQuery = parseAsStringLiteral(SCENARIO_IDS).withDefault("novo");
const sectionQuery = parseAsStringLiteral(SECTIONS).withDefault("visao-geral");

const TABS: Record<Section, { label: string; icon: typeof Users }> = {
  "visao-geral": { label: "Visão geral", icon: LayoutDashboard },
  turmas: { label: "Turmas", icon: BookOpen },
  alunos: { label: "Alunos", icon: Users },
  agenda: { label: "Agenda", icon: CalendarDays },
  indicadores: { label: "Indicadores", icon: ChartNoAxesColumn },
  cadastro: { label: "Cadastro", icon: UserRound },
};
/** The same place has another name where the direction gives it another job. */
const NAMES: Partial<Record<Direction, Partial<Record<Section, string>>>> = {
  b: { "visao-geral": "Turmas e alunos" },
  c: { "visao-geral": "Semana", turmas: "Turmas e alunos" },
};
const VIEWS = { a: DirectionA, b: DirectionB, c: DirectionC };

export function TeacherRecordWorkshop(): ReactElement {
  const [direction] = useQueryState("direcao", directionQuery);
  const [scenario] = useQueryState("cenario", scenarioQuery);
  const [bar] = useQueryState("barra", parseAsBoolean.withDefault(true));
  const [linked, setSection] = useQueryState("secao", sectionQuery);
  const switchSection = useSectionCarousel({ order: SECTIONS, scope: "recordCarousel" });
  const sections = DIRECTION_SECTIONS[direction];
  const section = sections.includes(linked) ? linked : "visao-geral";
  const navigate = (next: Section): void =>
    switchSection(section, { next, update: () => void setSection(next) });
  const teacher = teacherFor(scenario);
  const loading = scenario === "carregando";
  const View = VIEWS[direction];
  return (
    <div data-page-scroll="internal" className={styles.scrollport}>
      <div className={styles.pageBody}>
        <div className={styles.sections}>
          <RecordTabs
            orientation="vertical"
            value={section}
            onValueChange={(value) => {
              const next = sections.find((item) => item === value);
              if (next) navigate(next);
            }}
          >
            <div className={styles.header}>
              <RecordHeader teacher={teacher} loading={loading} />
            </div>
            <aside className={rail.rail}>
              <TabsList aria-label="Seções do docente">
                {sections.map((id) => {
                  const { label, icon: Icon } = TABS[id];
                  return (
                    <TabsTab key={id} value={id}>
                      <Icon aria-hidden="true" />
                      <span className={rail.railLabel}>{NAMES[direction]?.[id] ?? label}</span>
                    </TabsTab>
                  );
                })}
              </TabsList>
            </aside>
            <TabsPanel key={`${direction}-${section}`} value={section}>
              <div className={styles.tabContent} key={scenario}>
                {section === "cadastro" ? (
                  <RegistrationStandIn teacher={teacher} />
                ) : (
                  <View {...{ teacher, loading, section, navigate }} />
                )}
              </div>
            </TabsPanel>
          </RecordTabs>
        </div>
      </div>
      {bar && <WorkshopBar />}
    </div>
  );
}

/** The load moves up here; e-mail is in Cadastro and access shows only when it is off. */
function RecordHeader({ teacher, loading }: { teacher: Teacher; loading: boolean }): ReactElement {
  const { students, weekMinutes } = summaryOf(teacher);
  const facts = [
    plural(teacher.classes.length, "turma", "turmas"),
    plural(students, "aluno", "alunos"),
    `${hours(weekMinutes)} por semana`,
  ];
  return (
    <DetailHeader
      size="sm"
      title={loading ? <InlineSkeleton shape="block" className="h-7 w-64" /> : teacher.name}
      leading={loading ? <InlineSkeleton className="size-8" /> : <Avatar name={teacher.name} />}
      metadata={
        <>
          <div className={styles.status}>
            {loading && <InlineSkeleton shape="block" className="h-5 w-12" />}
            {!loading && (
              <Badge variant={teacher.departure ? "neutral" : "success"}>
                {teacher.departure ? "Desligado" : "Ativo"}
              </Badge>
            )}
            <Button variant="ghost" size="icon-sm" aria-label="Editar dados" disabled={loading}>
              <Pencil aria-hidden="true" />
            </Button>
            {!teacher.departure && (
              <Button variant="ghost" size="icon-sm" aria-label="Mais ações" disabled={loading}>
                <MoreHorizontal aria-hidden="true" />
              </Button>
            )}
          </div>
          {loading && <InlineSkeleton className="h-3.5 w-56" />}
          {!loading && teacher.classes.length > 0 && (
            <p className={styles.headerFacts}>{facts.join(" · ")}</p>
          )}
          {!loading && teacher.departure && (
            <Badge variant="destructive">Sem acesso ao sistema</Badge>
          )}
        </>
      }
    />
  );
}

function WorkshopBar(): ReactElement {
  const [direction, setDirection] = useQueryState("direcao", directionQuery);
  const [scenario, setScenario] = useQueryState("cenario", scenarioQuery);
  const [, setChosen] = useQueryState("turma");
  return (
    <div className={styles.bar} role="region" aria-label="Controles do protótipo">
      <SegmentedControl
        size="sm"
        aria-label="Direção"
        value={direction}
        onValueChange={(value) => value && void setDirection(value as Direction)}
      >
        {DIRECTIONS.map((id) => (
          <SegmentedControlItem key={id} value={id}>
            {DIRECTION_LABELS[id]}
          </SegmentedControlItem>
        ))}
      </SegmentedControl>
      <Popover>
        <PopoverTrigger render={<Button size="sm" variant="ghost" />}>
          <SlidersHorizontal aria-hidden="true" />
          {SCENARIOS.find((item) => item.id === scenario)?.label}
        </PopoverTrigger>
        <PopoverContent side="top" align="end">
          <div className={styles.scenarios} role="group" aria-label="Cenário">
            {SCENARIOS.map((item) => (
              <Button
                key={item.id}
                size="sm"
                variant={scenario === item.id ? "secondary" : "ghost"}
                aria-pressed={scenario === item.id}
                onClick={() => {
                  void setChosen(null);
                  void setScenario(item.id);
                }}
              >
                {item.label}
              </Button>
            ))}
          </div>
        </PopoverContent>
      </Popover>
    </div>
  );
}
