"use client";
import { RecordTabs } from "~/components/record-tabs";
import { useEffect, useState, type ReactElement } from "react";
import {
  BookOpen,
  MoreHorizontal,
  PanelLeftOpen,
  PanelLeftClose,
  LayoutDashboard,
  AlertCircle,
  CalendarDays,
  ChartNoAxesCombined,
} from "lucide-react";
import { parseAsString, parseAsStringLiteral, useQueryState } from "nuqs";
import {
  Button,
  Popover,
  PopoverClose,
  PopoverContent,
  PopoverTrigger,
  TabsList,
  TabsPanel,
  TabsTab,
} from "@lazuli/ui";
import { trpc } from "~/lib/trpc";
import type { RouterOutputs } from "@lazuli/api";
import { useSectionCarousel } from "~/lib/use-section-carousel";
import { ClassRecentOccurrences } from "./class-recent-occurrences";
import { PlanStatusDialog } from "~/features/class-organization/continuity";
import { ClassPageLoading } from "./class-page-loading";
import { ClassIdentityHeader, ClassOverview } from "./class-overview";
import { CapacityDialog } from "./capacity-dialog";
import { AssignmentDialog } from "../teachers/assignment-dialog";
import { ClassPerformance } from "~/features/assessments/class-performance";
import { ClassLessons } from "./class-lessons";
import { RosterSection } from "./roster-section";
import {
  GenerationState,
  useSessionGeneration,
  generationCopy,
} from "../class-records/generation-notice";
import styles from "./class-page.module.css";
import { PlanningWorkspace } from "~/features/stage-planning/workspace";
import planningStyles from "~/features/stage-planning/planning.module.css";

const OVERVIEW_SECTION = "visao-geral";
const SECTIONS = [OVERVIEW_SECTION, "alunos", "desempenho", "aulas", "planejamento"] as const;
const REDUCED_ARRIVAL_DELAY_MS = 100;
const ARRIVAL_DELAY_MS = 460;

export function ClassPage({ id }: { id: string }): ReactElement {
  const query = trpc.classes.byId.useQuery({ id }, { retry: false });
  return (
    <div data-page-scroll="internal" className={styles.scrollport}>
      <div className="flex min-h-0 w-full min-w-0 flex-1 flex-col px-4 py-5 sm:px-6 lg:px-8">
        {query.isError && (
          <div role="alert" className="space-y-2">
            <p>
              {query.error.data?.code === "NOT_FOUND"
                ? "Turma não encontrada."
                : "Não foi possível carregar a turma."}
            </p>
            <Button variant="secondary" onClick={() => void query.refetch()}>
              Tentar novamente
            </Button>
          </div>
        )}
        {query.isPending && <ClassPageLoading />}
        {query.data && <ClassDetailView key={id} detail={query.data} />}
      </div>
    </div>
  );
}

function ClassDetailView({ detail }: { detail: RouterOutputs["classes"]["byId"] }): ReactElement {
  const [action, setAction] = useQueryState("acao", parseAsString);
  const [arrivalReady, setArrivalReady] = useState(action !== "professor");
  useEffect(() => {
    if (arrivalReady) return;
    const delay = globalThis.matchMedia("(prefers-reduced-motion: reduce)").matches
      ? REDUCED_ARRIVAL_DELAY_MS
      : ARRIVAL_DELAY_MS;
    const timer = globalThis.setTimeout(() => setArrivalReady(true), delay);
    return () => globalThis.clearTimeout(timer);
  }, [arrivalReady]);
  const assigning = action === "professor" && arrivalReady;
  const setAssigning = (open: boolean): void => {
    setArrivalReady(true);
    void setAction(open ? "professor" : null);
  };
  const [feedback, setFeedback] = useState("");
  const [capacityOpen, setCapacityOpen] = useState(false);
  return (
    <>
      <ClassSections
        detail={detail}
        onDissolve={() => void setAction("desfazer")}
        onAssign={() => setAssigning(true)}
        editCapacity={() => setCapacityOpen(true)}
      />
      {feedback && <p role="status">{feedback}</p>}
      {action === "desfazer" && detail.canDissolve && (
        <PlanStatusDialog
          open={false}
          classroom={{ id: detail.id, name: detail.portalClassName }}
          onClose={() => void setAction(null)}
          onFeedback={setFeedback}
        />
      )}
      {assigning && (
        <AssignmentDialog
          classId={detail.id}
          classCode={detail.portalClassName}
          onClose={() => setAssigning(false)}
        />
      )}
      {capacityOpen && <CapacityDialog detail={detail} onClose={() => setCapacityOpen(false)} />}
    </>
  );
}

function ClassSections({
  detail,
  editCapacity,
  onDissolve,
  onAssign,
}: {
  onDissolve: () => void;
  onAssign: () => void;
  detail: RouterOutputs["classes"]["byId"];
  editCapacity: () => void;
}): ReactElement {
  const [section, setSection] = useQueryState(
    "secao",
    parseAsStringLiteral(SECTIONS).withDefault(OVERVIEW_SECTION),
  );
  const generation = useSessionGeneration({ classId: detail.id });
  const pendingLessons = usePendingLessonCount(detail.id);
  const switchSection = useSectionCarousel({ order: SECTIONS, scope: "recordCarousel" });
  const changeSection = (value: string): void => {
    const selected = SECTIONS.find((candidate) => candidate === value) ?? OVERVIEW_SECTION;
    switchSection(activeSection, { next: selected, update: () => void setSection(selected) });
  };
  // Old links to the roster now open the combined overview.
  const activeSection =
    section === "alunos" || (section === "planejamento" && detail.scheduleType !== "REGULAR")
      ? OVERVIEW_SECTION
      : section;
  return (
    <div
      className={styles.sections}
      data-planning={(section === "planejamento" && detail.scheduleType === "REGULAR") || undefined}
      data-lessons={section === "aulas" || undefined}
      data-overview={activeSection === OVERVIEW_SECTION || undefined}
    >
      <RecordTabs value={activeSection} onValueChange={changeSection} orientation="vertical">
        <div className={styles.header}>
          <ClassIdentityHeader
            detail={detail}
            onAssign={onAssign}
            navigation={
              <ClassActions
                onDissolve={detail.canDissolve ? onDissolve : undefined}
                row={generation.data?.[0]}
              />
            }
          />
        </div>
        <ClassTabs regular={detail.scheduleType === "REGULAR"} pendingLessons={pendingLessons} />
        <ClassSectionPanels detail={detail} editCapacity={editCapacity} />
        <div className={styles.notice}>
          <GenerationState query={generation} showReady />
        </div>
      </RecordTabs>
    </div>
  );
}

function ClassActions({
  row,
  onDissolve,
}: {
  row: RouterOutputs["sessionGeneration"]["status"][number] | undefined;
  onDissolve: (() => void) | undefined;
}): ReactElement | null {
  const utils = trpc.useUtils();
  const generate = trpc.classes.generateSessions.useMutation({
    onSuccess: () => utils.sessionGeneration.status.invalidate(),
  });
  if (!onDissolve && !row?.canGenerate) return null;
  return (
    <Popover>
      <PopoverTrigger
        render={<Button size="icon-sm" variant="ghost" aria-label="Ações da turma" />}
      >
        <MoreHorizontal aria-hidden="true" />
      </PopoverTrigger>
      <PopoverContent align="end" size="menu" showArrow={false}>
        <div className="grid gap-1">
          {row?.canGenerate && (
            <Button
              size="sm"
              variant="ghost"
              disabled={generate.isPending}
              onClick={() => generate.mutate({ classId: row.classId })}
            >
              {generate.isPending ? "Solicitando…" : generationCopy(row).action}
            </Button>
          )}
          {generate.isError && (
            <p role="alert" className="text-caption text-destructive">
              {generate.error.message}
            </p>
          )}
          {onDissolve && (
            <PopoverClose
              render={<Button variant="destructive-ghost" size="sm" onClick={onDissolve} />}
            >
              Desfazer turma
            </PopoverClose>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}

function ClassSectionPanels({
  detail,
  editCapacity,
}: {
  detail: RouterOutputs["classes"]["byId"];
  editCapacity: () => void;
}): ReactElement {
  return (
    <>
      <TabsPanel value={OVERVIEW_SECTION}>
        <ClassOverview detail={detail} editCapacity={editCapacity} />
        <div className={styles.overviewWorkspace}>
          <ClassRecentOccurrences classId={detail.id} />
          <RosterSection classId={detail.id} showStage={detail.scheduleType === "PERSONALIZED"} />
        </div>
      </TabsPanel>
      <TabsPanel value="desempenho">
        <ClassPerformance classId={detail.id} />
      </TabsPanel>
      <TabsPanel value="aulas" className="flex flex-1 flex-col">
        <ClassLessons classId={detail.id} />
      </TabsPanel>
      {detail.scheduleType === "REGULAR" && <ClassPlanningPanel classId={detail.id} />}
    </>
  );
}

function usePendingLessonCount(classId: string): number {
  const progress = trpc.classRecords.progress.useQuery(
    { classId },
    { retry: false, refetchInterval: 60_000 },
  );
  return progress.data?.pendingCount ?? 0;
}

function ClassPlanningPanel({ classId }: { classId: string }): ReactElement {
  return (
    <TabsPanel value="planejamento">
      <div className={planningStyles.classPanel}>
        <PlanningWorkspace classId={classId} />
      </div>
    </TabsPanel>
  );
}

function ClassTabs({
  regular,
  pendingLessons,
}: {
  regular: boolean;
  pendingLessons: number;
}): ReactElement {
  const [expanded, setExpanded] = useState(false);
  const ToggleIcon = expanded ? PanelLeftClose : PanelLeftOpen;
  return (
    <aside className={styles.railSlot} data-expanded={expanded || undefined}>
      <div className={styles.rail}>
        <Button
          size="icon-sm"
          variant="ghost"
          aria-expanded={expanded}
          aria-controls="class-sections"
          aria-label={expanded ? "Recolher menu da turma" : "Expandir menu da turma"}
          onClick={() => setExpanded(!expanded)}
        >
          <ToggleIcon aria-hidden="true" />
        </Button>
        <TabsList id="class-sections" aria-label="Seções da turma">
          <TabsTab value={OVERVIEW_SECTION} title="Visão geral">
            <LayoutDashboard aria-hidden="true" />
            <span className={styles.railLabel}>Visão geral</span>
          </TabsTab>
          <TabsTab value="desempenho" title="Desempenho">
            <ChartNoAxesCombined aria-hidden="true" />
            <span className={styles.railLabel}>Desempenho</span>
          </TabsTab>
          <TabsTab value="aulas" title="Aulas">
            <CalendarDays aria-hidden="true" />
            <span className={styles.railLabel}>Aulas</span>
            {pendingLessons > 0 && <PendingLessonsAlert count={pendingLessons} />}
          </TabsTab>
          {regular && (
            <TabsTab value="planejamento" title="Planejamento">
              <BookOpen aria-hidden="true" />
              <span className={styles.railLabel}>Planejamento</span>
            </TabsTab>
          )}
        </TabsList>
      </div>
    </aside>
  );
}

function PendingLessonsAlert({ count }: { count: number }): ReactElement {
  const label = `${count} ${count === 1 ? "aula sem registro" : "aulas sem registro"} há pelo menos 3 dias`;
  return (
    <span className="text-warning" title={label}>
      <AlertCircle className={styles.lessonAlert} aria-hidden="true" />
      <span className="sr-only">{label}</span>
    </span>
  );
}
