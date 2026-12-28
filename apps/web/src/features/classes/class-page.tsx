"use client";
import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import { RecordTabs } from "~/components/record-tabs";
import { useEffect, useState, type ReactElement } from "react";
import {
  BookOpen,
  MoreHorizontal,
  LayoutDashboard,
  AlertCircle,
  CalendarDays,
  ChartNoAxesCombined,
} from "lucide-react";
import { parseAsString, parseAsStringLiteral, useQueryState, useQueryStates } from "nuqs";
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
import { PlanStatusDialog } from "~/features/class-formation/plan-status-dialog";
import { ClassPageLoading } from "./class-page-loading";
import { ClassIdentityHeader, ClassOverview } from "./class-overview";
import { CapacityDialog } from "./capacity-dialog";
import { AssignmentDialog } from "../teachers/assignment-dialog";
import { ClassPerformance } from "~/features/assessments/class-performance";
import { ClassLessons } from "./class-lessons";
import {
  GenerationState,
  useSessionGeneration,
  GenerationAction,
} from "../class-records/generation-notice";
import styles from "./class-page.module.css";
import rail from "~/components/record-tabs-rail.module.css";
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
      <div className={styles.pageBody}>
        {query.isError && (
          <div role="alert" className="space-y-2">
            <p>
              {query.error.data?.code === "NOT_FOUND"
                ? copyPt.classNotFound2
                : copyPt.unableToLoadTheClass}
            </p>
            <Button variant="secondary" onClick={() => void query.refetch()}>
              {copyPt.tryAgain2}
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
  const generation = useSessionGeneration({ classId: detail.id });
  const progress = trpc.classRecords.progress.useQuery(
    { classId: detail.id },
    { retry: false, refetchInterval: 60_000 },
  );
  const { section, activeSection, changeSection } = useClassSection(detail.scheduleType);
  return (
    <div
      className={styles.sections}
      data-planning={
        (section === "planejamento" && detail.scheduleType !== "PERSONALIZED") || undefined
      }
      data-overview={activeSection === OVERVIEW_SECTION || undefined}
      data-lessons={section === "aulas" || undefined}
    >
      <RecordTabs
        value={activeSection}
        onValueChange={(value: string) => changeSection(value)}
        orientation="vertical"
      >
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
        <ClassTabs
          regular={detail.scheduleType !== "PERSONALIZED"}
          pendingLessons={progress.data?.pendingCount ?? 0}
        />
        <TabsPanel value={OVERVIEW_SECTION}>
          <ClassOverview
            detail={detail}
            editCapacity={editCapacity}
            progress={progress}
            onAssign={onAssign}
            onReviewLessons={(lessonId) => changeSection("aulas", lessonId)}
          />
        </TabsPanel>
        <ClassSectionPanels detail={detail} />
        <div className={styles.notice}>
          <GenerationState query={generation} classScoped />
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
  if (!onDissolve && !row?.canGenerate) return null;
  return (
    <Popover>
      <PopoverTrigger
        render={<Button size="icon-sm" variant="ghost" aria-label={copyPt.classActions} />}
      >
        <MoreHorizontal aria-hidden="true" />
      </PopoverTrigger>
      <PopoverContent align="end" size="menu" showArrow={false}>
        <div className="grid gap-1">
          {row?.canGenerate && <GenerationAction row={row} />}
          {onDissolve && (
            <PopoverClose
              render={<Button variant="destructive-ghost" size="sm" onClick={onDissolve} />}
            >
              {copyPt.undoClass}
            </PopoverClose>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}

function ClassSectionPanels({
  detail,
}: {
  detail: RouterOutputs["classes"]["byId"];
}): ReactElement {
  return (
    <>
      <TabsPanel value="desempenho">
        <ClassPerformance classId={detail.id} />
      </TabsPanel>
      <TabsPanel value="aulas" className="flex flex-1 flex-col">
        <ClassLessons classId={detail.id} />
      </TabsPanel>
      {detail.scheduleType !== "PERSONALIZED" && <ClassPlanningPanel classId={detail.id} />}
    </>
  );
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
  return (
    <aside className={rail.rail}>
      <TabsList aria-label={copyPt.classSections}>
        <TabsTab value={OVERVIEW_SECTION}>
          <LayoutDashboard aria-hidden="true" />
          <span className={rail.railLabel}>{copyPt.overview}</span>
        </TabsTab>
        <TabsTab value="desempenho">
          <ChartNoAxesCombined aria-hidden="true" />
          <span className={rail.railLabel}>{copyPt.performance}</span>
        </TabsTab>
        <TabsTab value="aulas">
          <CalendarDays aria-hidden="true" />
          <span className={rail.railLabel}>{copyPt.lessons}</span>
          {pendingLessons > 0 && <PendingLessonsAlert count={pendingLessons} />}
        </TabsTab>
        {regular && (
          <TabsTab value="planejamento">
            <BookOpen aria-hidden="true" />
            <span className={rail.railLabel}>{copyPt.planning}</span>
          </TabsTab>
        )}
      </TabsList>
    </aside>
  );
}

function PendingLessonsAlert({ count }: { count: number }): ReactElement {
  const label = formatMessage(
    copyPt.formatForAtLeast3Days,
    count,
    count === 1 ? copyPt.lessonWithoutRegistration : copyPt.lessonsWithoutRegistration2,
  );
  return (
    <span className={styles.lessonAlert} title={label}>
      <AlertCircle className="size-2.5" aria-hidden="true" />
      <span className="sr-only">{label}</span>
    </span>
  );
}

function useClassSection(scheduleType: RouterOutputs["classes"]["byId"]["scheduleType"]): {
  section: string;
  activeSection: (typeof SECTIONS)[number];
  changeSection: (value: string, lessonId?: string) => void;
} {
  const [{ secao: section }, setLocation] = useQueryStates({
    secao: parseAsStringLiteral(SECTIONS).withDefault(OVERVIEW_SECTION),
    aula: parseAsString,
  });
  const switchSection = useSectionCarousel({ order: SECTIONS, scope: "recordCarousel" });
  const changeSection = (value: string, lessonId?: string): void => {
    const selected = SECTIONS.find((candidate) => candidate === value) ?? OVERVIEW_SECTION;
    switchSection(activeSection, {
      next: selected,
      update: () =>
        void setLocation(lessonId ? { secao: selected, aula: lessonId } : { secao: selected }),
    });
  };
  // Old links to the roster now open the combined overview.
  const activeSection =
    section === "alunos" || (section === "planejamento" && scheduleType === "PERSONALIZED")
      ? OVERVIEW_SECTION
      : section;
  return { section, activeSection, changeSection };
}
