"use client";

import { useEffect, useState, type ReactElement } from "react";
import dynamic from "next/dynamic";
import { BookOpen, LayoutDashboard, UserRound, Users } from "lucide-react";
import { parseAsStringLiteral, useQueryState } from "nuqs";
import type { RouterOutputs } from "@lazuli/api";
import { TabsList, TabsPanel, TabsTab } from "@lazuli/ui";
import { RecordTabs } from "~/components/record-tabs";
import rail from "~/components/record-tabs-rail.module.css";
import frame from "~/components/record-tabs.module.css";
import { useSectionCarousel } from "~/lib/use-section-carousel";
import { TeacherHeader } from "./teacher-header";
import { TeacherHeaderLoading } from "./teacher-loading";
import { TeacherMetrics } from "./teacher-metrics";
import { TeacherClassesPanelLoading, TeacherRegistrationLoading } from "./teacher-section-loading";
import { TeacherStudentsLoading } from "./teacher-students-loading";
import styles from "./teacher-overview.module.css";

const TeacherClassesPanel = dynamic(
  () => import("./teacher-classes-panel").then((module) => module.TeacherClassesPanel),
  { loading: TeacherClassesPanelLoading },
);
const TeacherStudents = dynamic(
  () => import("./teacher-students").then((module) => module.TeacherStudents),
  { loading: TeacherStudentsLoading },
);
const TeacherRegistration = dynamic(
  () => import("./teacher-registration").then((module) => module.TeacherRegistration),
  { loading: TeacherRegistrationLoading },
);

const OVERVIEW_SECTION = "visao-geral";
const SECTIONS = [OVERVIEW_SECTION, "turmas", "alunos", "cadastro"] as const;
type TeacherSection = (typeof SECTIONS)[number];

const sectionQuery = parseAsStringLiteral(SECTIONS).withDefault(OVERVIEW_SECTION);

export function TeacherSections({
  id,
  teacher,
  onEdit,
  onDepart,
  back,
}: {
  id: string;
  teacher: RouterOutputs["teachers"]["byId"] | undefined;
  onEdit: () => void;
  onDepart: () => void;
  back: string;
}): ReactElement {
  const [section, setSection] = useQueryState("secao", sectionQuery);
  const [busy, setBusy] = useState(false);
  const switchSection = useSectionCarousel({ order: SECTIONS, scope: "recordCarousel" });

  useLegacyTeacherSection(setSection);

  function navigate(next: TeacherSection): void {
    if (busy) return;
    switchSection(section, { next, update: () => void setSection(next, { history: "push" }) });
  }

  return (
    <div className={`${frame.frame} ${styles.sections}`}>
      <RecordTabs
        orientation="vertical"
        value={section}
        onValueChange={(value) => {
          const next = SECTIONS.find((item) => item === value);
          if (next) navigate(next);
        }}
      >
        <div className={styles.recordHeader}>
          {teacher ? (
            <TeacherHeader {...{ teacher, onEdit, onDepart }} />
          ) : (
            <TeacherHeaderLoading />
          )}
        </div>
        <TeacherSectionMenu busy={busy} />
        <TabsPanel key={section} value={section}>
          <div
            className={styles.sectionContent}
            data-overview={section === OVERVIEW_SECTION || undefined}
            data-registration={section === "cadastro" || undefined}
          >
            {section === OVERVIEW_SECTION && (
              <TeacherMetrics
                teacherName={teacher?.name ?? null}
                id={id}
                onStudents={() => navigate("alunos")}
              />
            )}
            {section === "turmas" && <TeacherClassesPanel id={id} back={back} />}
            {section === "alunos" && <TeacherStudents id={id} />}
            {section === "cadastro" &&
              (teacher ? (
                <TeacherRegistration teacher={teacher} onEdit={onEdit} onBusyChange={setBusy} />
              ) : (
                <TeacherRegistrationLoading />
              ))}
          </div>
        </TabsPanel>
      </RecordTabs>
    </div>
  );
}

function useLegacyTeacherSection(
  setSection: (section: TeacherSection) => Promise<URLSearchParams>,
): void {
  useEffect(() => {
    // Bookmarks from the single-page record used fragments for the same sections.
    function migrateFragment(): void {
      const legacy = SECTIONS.find((value) => `#${value}` === globalThis.location.hash);
      if (!legacy) return;
      const url = new URL(globalThis.location.href);
      url.hash = "";
      globalThis.history.replaceState(globalThis.history.state, "", url);
      void setSection(legacy);
    }
    migrateFragment();
    globalThis.addEventListener("hashchange", migrateFragment);
    return () => globalThis.removeEventListener("hashchange", migrateFragment);
  }, [setSection]);
}

function TeacherSectionMenu({ busy }: { busy: boolean }): ReactElement {
  return (
    <aside className={rail.rail}>
      <TabsList aria-label="Seções do docente">
        <TabsTab value={OVERVIEW_SECTION} disabled={busy}>
          <LayoutDashboard aria-hidden="true" />
          <span className={rail.railLabel}>Visão geral</span>
        </TabsTab>
        <TabsTab value="turmas" disabled={busy}>
          <BookOpen aria-hidden="true" />
          <span className={rail.railLabel}>Turmas</span>
        </TabsTab>
        <TabsTab value="alunos" disabled={busy}>
          <Users aria-hidden="true" />
          <span className={rail.railLabel}>Alunos</span>
        </TabsTab>
        <TabsTab value="cadastro" disabled={busy}>
          <UserRound aria-hidden="true" />
          <span className={rail.railLabel}>Cadastro</span>
        </TabsTab>
      </TabsList>
    </aside>
  );
}
