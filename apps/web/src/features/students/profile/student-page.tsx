"use client";
import copyPt from "../../../i18n/pt";
import { RecordTabs, RecordTabsList } from "~/components/record-tabs";

import { useEffect, useState, type ReactElement, type ReactNode } from "react";
import dynamic from "next/dynamic";
import { BookOpen, CalendarDays, LayoutDashboard, UserRound, Wallet } from "lucide-react";
import { parseAsStringLiteral, useQueryState } from "nuqs";
import type { RouterOutputs } from "@lazuli/api";
import { DetailHeader, InlineSkeleton, TabsPanel, TabsTab, cn, useArrival } from "@lazuli/ui";
import { firstTwoNames } from "~/lib/format";
import { trpc } from "~/lib/trpc";
import { useAnimationPreviewDelay } from "~/lib/animation-preview";
import { StudentPhoto } from "~/features/student-documents/student-photo";

import {
  useStudentProfile,
  useStudentPedagogy,
  useStudentSectionData,
  type StudentProfile,
} from "./logic";
import { StudentStatus } from "./student-identity";
import { ProfileError } from "./profile-shared";

import { StudentFinanceLoading } from "./student-finance-loading";
import type { StudentFinanceState } from "./finance-logic";
import { StudentRegistrationLoading } from "./student-registration-loading";

import { StudentOverview } from "./student-overview";
import { StudentAgendaAction } from "./student-agenda-action";

import { PlanningLoading } from "~/features/stage-planning/planning-loading";
import { PedagogyLoading } from "./student-loading";
import { useSectionCarousel } from "~/lib/use-section-carousel";
import { useStaffAccess } from "~/lib/staff-access-context";
import styles from "./student-profile.module.css";

// Only the active section participates in the initial client graph.
const StudentRegistrationSection = dynamic(
  () => import("./student-registration").then((module) => module.StudentRegistrationSection),
  { loading: StudentRegistrationLoading },
);
const StudentPedagogySection = dynamic(
  () => import("./student-pedagogy").then((module) => module.StudentPedagogySection),
  { loading: PedagogyLoading },
);
const StudentFinanceSection = dynamic(
  () => import("./student-finance").then((module) => module.StudentFinanceSection),
  { loading: StudentFinanceLoading },
);
const StudentPlanning = dynamic(
  () =>
    import("~/features/stage-planning/student-planning").then((module) => module.StudentPlanning),
  { loading: PlanningLoading },
);

const StudentFormationDialog = dynamic(() =>
  import("./student-formation-dialog").then((module) => module.StudentFormationDialog),
);

const StudentContractRenewal = dynamic(() =>
  import("./student-contract-renewal").then((module) => module.StudentContractRenewal),
);

const OVERVIEW_SECTION = "visao-geral";
const PEDAGOGY_SECTION = "pedagogico";
const PLANNING_SECTION = "planejamento";
const SECTIONS = [
  OVERVIEW_SECTION,
  "cadastro",
  PEDAGOGY_SECTION,
  PLANNING_SECTION,
  "financeiro",
] as const;
const PREVIEW_DELAY_MS = 1800;
/** Dialogs opened by the URL wait for the values to settle (`lz-arrive`). */
const ENTRANCE_DURATION_MS = 280;
const SECTION_QUERY = "secao";
type StudentSection = (typeof SECTIONS)[number];
type PageProps = { id: string; pedagogyWorkspacePreview?: ReactNode };
type SectionsProps = PageProps & { profile: StudentProfile | undefined };

export function StudentPage({ id, pedagogyWorkspacePreview }: PageProps): ReactElement {
  const profile = useStudentProfile(id);
  const [formationRequest, setFormationRequest] = useQueryState("revisarVinculo");
  const previewReady = useAnimationPreviewDelay(PREVIEW_DELAY_MS);
  return (
    <div data-page-scroll="internal" className="flex h-full min-h-0 flex-col">
      <div className="flex min-h-0 w-full min-w-0 flex-1 flex-col gap-5 px-4 py-5 sm:px-6 lg:px-8">
        {profile.isError ? (
          <ProfileError message={profile.error.message} onRetry={() => void profile.refetch()} />
        ) : (
          <StudentSections
            key={id}
            id={id}
            profile={previewReady ? profile.data : undefined}
            pedagogyWorkspacePreview={pedagogyWorkspacePreview}
          />
        )}
      </div>
      {profile.data && formationRequest && (
        <StudentFormationDialog
          key={formationRequest}
          request={formationRequest}
          studentId={id}
          close={() => void setFormationRequest(null)}
        />
      )}
    </div>
  );
}

function StudentSections({ id, profile, pedagogyWorkspacePreview }: SectionsProps): ReactElement {
  const [linkedSection, setSection] = useQueryState(
    SECTION_QUERY,
    parseAsStringLiteral(SECTIONS).withDefault(OVERVIEW_SECTION),
  );
  // The financial section is a student's contracts and receivables; without them it is absent.
  const showFinance = useStaffAccess().can("contracts-receivables");
  const requestedSection =
    !showFinance && linkedSection === "financeiro" ? OVERVIEW_SECTION : linkedSection;
  const { pedagogy, finance, hasPpt } = useStudentSectionData(id, {
    section: requestedSection,
    canViewFinance: showFinance,
  });
  const entranceComplete = useEntranceComplete(Boolean(profile));
  const [registrationBusy, setRegistrationBusy] = useState(false);
  const { activeSection, activeTab, navigate } = useStudentSectionNavigation({
    section: requestedSection,
    setSection: (next) => {
      void setSection(next);
    },
    pedagogyReady: Boolean(pedagogy.data),
    hasPpt,
    registrationBusy,
  });
  const header = studentHeaderProps({
    showFinance,
    id,
    profile,
    pedagogy,
    registrationBusy,
    activeSection,
    entranceComplete,
    financePending: finance.isPending,
    pendingRenewals: finance.data?.pendingRenewals,
    overdueCents: finance.data?.overdueCents ?? 0,
  });
  const content = {
    section: activeSection,
    id,
    profile,
    pedagogy,
    hasPpt,
    latestTermination: finance.data?.latestTermination,
    finance,
    pedagogyWorkspacePreview,
    navigate,
    onBusyChange: setRegistrationBusy,
  } satisfies Parameters<typeof SectionContent>[0];
  return (
    <StudentSectionsView
      {...{ profile, activeSection, activeTab, entranceComplete, navigate, header, content }}
    />
  );
}

function StudentSectionsView({
  profile,
  activeSection,
  activeTab,
  entranceComplete,
  navigate,
  header,
  content,
}: {
  profile: StudentProfile | undefined;
  activeSection: StudentSection;
  activeTab: StudentSection;
  entranceComplete: boolean;
  navigate: ReturnType<typeof useStudentSectionNavigation>["navigate"];
  header: Omit<Parameters<typeof SectionsHeader>[0], "showPlanning">;
  content: Parameters<typeof SectionContent>[0];
}): ReactElement {
  return (
    <div
      className={styles.sections}
      data-registration={activeSection === "cadastro" || undefined}
      data-overview={activeSection === OVERVIEW_SECTION || undefined}
      data-ready={Boolean(profile) || undefined}
      data-entering={profile && !entranceComplete ? true : undefined}
    >
      <RecordTabs
        value={activeTab}
        onValueChange={(value) => {
          const next = SECTIONS.find((item) => item === value);
          if (next) navigate(next);
        }}
      >
        <SectionsHeader
          {...header}
          showPlanning={
            content.hasPpt ||
            Boolean(profile?.hasPptEnrollment) ||
            activeSection === PLANNING_SECTION
          }
        />
        <TabsPanel key={activeSection} value={activeTab}>
          <SectionContent {...content} />
        </TabsPanel>
      </RecordTabs>
    </div>
  );
}

function studentHeaderProps({
  showFinance,
  id,
  profile,
  pedagogy,
  registrationBusy,
  activeSection,
  entranceComplete,
  financePending,
  pendingRenewals,
  overdueCents,
}: {
  showFinance: boolean;
  id: string;
  profile: StudentProfile | undefined;
  pedagogy: ReturnType<typeof useStudentPedagogy>;
  registrationBusy: boolean;
  activeSection: StudentSection;
  entranceComplete: boolean;
  financePending: boolean;
  pendingRenewals: RouterOutputs["finance"]["studentSummary"]["pendingRenewals"] | undefined;
  overdueCents: number;
}): Omit<Parameters<typeof SectionsHeader>[0], "showPlanning"> {
  return {
    showFinance,
    id,
    profile,
    canSchedule: pedagogy.data
      ? pedagogy.data.enrollments.some((row) => row.current)
      : (profile?.hasCurrentEnrollment ?? false),
    registrationBusy,
    financeActive: activeSection === "financeiro",
    renewalReady: entranceComplete && Boolean(profile) && !financePending,
    pendingRenewals: pendingRenewals ?? [],
    overdueCents,
  };
}

function useStudentSectionNavigation({
  section,
  setSection,
  pedagogyReady,
  hasPpt,
  registrationBusy,
}: {
  section: StudentSection;
  setSection: (next: StudentSection) => void;
  pedagogyReady: boolean;
  hasPpt: boolean;
  registrationBusy: boolean;
}): {
  activeSection: StudentSection;
  activeTab: StudentSection;
  navigate: (next: StudentSection) => void;
} {
  const switchSection = useSectionCarousel({ order: SECTIONS, scope: "recordCarousel" });
  const activeSection = resolveSection(section, { pedagogyReady, hasPpt });
  const activeTab = activeSection;
  const navigate = (next: StudentSection): void => {
    if (registrationBusy) return;
    switchSection(activeSection, { next, update: () => void setSection(next) });
  };
  return { activeSection, activeTab, navigate };
}

function useEntranceComplete(ready: boolean): boolean {
  const [complete, setComplete] = useState(false);
  useEffect(() => {
    if (!ready || complete) return;
    const timeout = globalThis.setTimeout(() => setComplete(true), ENTRANCE_DURATION_MS);
    return () => globalThis.clearTimeout(timeout);
  }, [ready, complete]);
  return complete;
}

function resolveSection(
  section: StudentSection,
  { pedagogyReady, hasPpt }: { pedagogyReady: boolean; hasPpt: boolean },
): StudentSection {
  if (section === PLANNING_SECTION && pedagogyReady && !hasPpt) return PEDAGOGY_SECTION;
  return section;
}

function SectionsHeader({
  showPlanning,
  showFinance,
  id,
  profile,
  canSchedule,
  registrationBusy,
  financeActive,
  renewalReady,
  pendingRenewals,
  overdueCents,
}: {
  id: string;
  profile: StudentProfile | undefined;
  showPlanning: boolean;
  showFinance: boolean;
  canSchedule: boolean;
  registrationBusy: boolean;
  financeActive: boolean;
  renewalReady: boolean;
  pendingRenewals: RouterOutputs["finance"]["studentSummary"]["pendingRenewals"];
  overdueCents: number;
}): ReactElement {
  return (
    <div className={styles.stickyHeader}>
      <StudentIdentityHeader
        id={id}
        profile={profile}
        canSchedule={canSchedule}
        renewalAction={
          financeActive && pendingRenewals.length > 0 ? (
            <StudentContractRenewal
              studentId={id}
              contracts={pendingRenewals}
              ready={renewalReady}
              overdueCents={overdueCents}
            />
          ) : undefined
        }
        navigation={
          <StudentTabsNavigation
            showPlanning={showPlanning}
            showFinance={showFinance}
            disabled={registrationBusy}
          />
        }
      />
    </div>
  );
}

type SectionContentProps = {
  section: StudentSection;
  id: string;
  profile: StudentProfile | undefined;
  pedagogy: ReturnType<typeof useStudentPedagogy>;
  hasPpt: boolean;
  finance: StudentFinanceState["summary"];
  latestTermination: RouterOutputs["finance"]["studentSummary"]["latestTermination"] | undefined;
  pedagogyWorkspacePreview: ReactNode;
  navigate: (section: StudentSection) => void;
  onBusyChange: (busy: boolean) => void;
};
type PedagogySectionProps = Pick<
  SectionContentProps,
  "section" | "id" | "profile" | "pedagogy" | "latestTermination" | "pedagogyWorkspacePreview"
>;

function SectionContent(props: SectionContentProps): ReactElement {
  const { section, id, profile, navigate, onBusyChange } = props;
  return (
    <div className={styles.tabContent}>
      {section === OVERVIEW_SECTION && (
        <StudentOverview
          studentId={id}
          profile={profile}
          navigate={navigate}
          pedagogy={props.pedagogy}
        />
      )}
      {section === "cadastro" && (
        <StudentRegistrationSection studentId={id} profile={profile} onBusyChange={onBusyChange} />
      )}
      {(section === PEDAGOGY_SECTION || section === PLANNING_SECTION) && (
        <PedagogySection {...props} />
      )}
      {section === "financeiro" && (
        <StudentFinanceSection id={id} profile={profile} summary={props.finance} />
      )}
    </div>
  );
}

function PedagogySection({
  section,
  id,
  profile,
  pedagogy,
  latestTermination,
  pedagogyWorkspacePreview,
}: PedagogySectionProps): ReactElement {
  if (section === PLANNING_SECTION) return <StudentPlanning studentId={id} />;
  if (profile)
    return (
      <StudentPedagogySection
        profile={profile}
        query={pedagogy}
        latestTermination={latestTermination}
        pedagogyWorkspacePreview={pedagogyWorkspacePreview}
      />
    );
  return <PedagogyLoading />;
}

function StudentIdentityHeader({
  id,
  profile,
  canSchedule,
  renewalAction,
  navigation,
}: {
  id: string;
  profile: StudentProfile | undefined;
  canSchedule: boolean;
  renewalAction: ReactNode;
  navigation: ReactNode;
}): ReactElement {
  const arrival = useArrival(Boolean(profile));
  // Same request as the profile, so the photo does not land as a later, separate change.
  const photoPending = trpc.studentDocuments.photo.useQuery({ studentId: id }).isPending;
  const photoArrival = useArrival(Boolean(profile) && !photoPending);
  if (!profile) return <StudentIdentityLoading navigation={navigation} />;
  return (
    <DetailHeader
      size="sm"
      title={<span className={arrival}>{firstTwoNames(profile.contact.fullName)}</span>}
      leading={
        photoPending ? (
          <InlineSkeleton className="size-10" />
        ) : (
          <StudentPhoto studentId={id} name={profile.contact.fullName} className={photoArrival} />
        )
      }
      metadata={
        <div className={cn(styles.headerFacts, arrival)}>
          <StudentStatus profile={profile} />
          <div className={styles.headerActions}>
            <StudentAgendaAction
              profile={profile}
              canSchedule={canSchedule}
              secondary={Boolean(renewalAction)}
            />
            {renewalAction}
          </div>
        </div>
      }
      actions={navigation}
    />
  );
}

/** Everything after the name moves with its length, so the status and the action wait with it. */
function StudentIdentityLoading({ navigation }: { navigation: ReactNode }): ReactElement {
  return (
    <DetailHeader
      size="sm"
      aria-busy
      title={<InlineSkeleton shape="block" className="h-7 w-48 max-w-full" />}
      leading={<InlineSkeleton className="size-10" />}
      metadata={
        <div className={styles.headerFacts}>
          <InlineSkeleton shape="block" className="h-5.25 w-12" />
          <InlineSkeleton shape="block" className="h-control-sm w-24" />
        </div>
      }
      actions={navigation}
    />
  );
}

function StudentTabsNavigation({
  disabled,
  showPlanning,
  showFinance,
}: {
  disabled: boolean;
  showPlanning: boolean;
  showFinance: boolean;
}): ReactElement {
  return (
    <RecordTabsList label={copyPt.studentSections}>
      <TabsTab value={OVERVIEW_SECTION} disabled={disabled}>
        <LayoutDashboard aria-hidden="true" /> {copyPt.overview}
      </TabsTab>
      <TabsTab value="cadastro">
        <UserRound aria-hidden="true" /> {copyPt.registration}
      </TabsTab>
      <TabsTab value={PEDAGOGY_SECTION} disabled={disabled}>
        <BookOpen aria-hidden="true" /> {copyPt.academics}
      </TabsTab>
      {showPlanning && (
        <TabsTab value={PLANNING_SECTION} disabled={disabled}>
          <CalendarDays aria-hidden="true" /> {copyPt.planning}
        </TabsTab>
      )}
      {showFinance && (
        <TabsTab value="financeiro" disabled={disabled}>
          <Wallet aria-hidden="true" /> {copyPt.finance}
        </TabsTab>
      )}
    </RecordTabsList>
  );
}
