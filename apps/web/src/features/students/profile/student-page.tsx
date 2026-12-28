"use client";
import { RecordTabs } from "~/components/record-tabs";

import { useEffect, useRef, useState, type ReactElement, type ReactNode } from "react";
import dynamic from "next/dynamic";
import { parseAsString, parseAsStringLiteral, useQueryState, useQueryStates } from "nuqs";
import type { RouterOutputs } from "@lazuli/api";
import { DetailHeader, InlineSkeleton, TabsPanel, cn, useArrival } from "@lazuli/ui";
import { namesakeHint } from "~/features/shared/namesake";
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

import { HeaderPlace } from "../finance/header-place";
import { FinanceLoading } from "../finance/finance-loading";
import type { StudentFinanceState } from "./finance-logic";
import { StudentRegistrationLoading } from "./student-registration-loading";

import { StudentRail } from "./student-rail";
import {
  OVERVIEW_SECTION,
  PEDAGOGY_SECTION,
  PLANNING_SECTION,
  SECTIONS,
  type StudentSection,
} from "./student-sections";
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
const StudentFinance = dynamic(
  () => import("../finance/student-finance").then((module) => module.StudentFinance),
  { loading: FinanceLoading },
);
const StudentPlanning = dynamic(
  () =>
    import("~/features/stage-planning/student-planning").then((module) => module.StudentPlanning),
  { loading: PlanningLoading },
);

const StudentContractDialog = dynamic(() =>
  import("./student-contract-dialog").then((module) => module.StudentContractDialog),
);

const PREVIEW_DELAY_MS = 1800;
/** Dialogs opened by the URL wait for the values to settle (`lz-arrive`). */
const ENTRANCE_DURATION_MS = 280;
const SECTION_QUERY = "secao";
type PageProps = { id: string; pedagogyWorkspacePreview?: ReactNode };
type SectionsProps = PageProps & { profile: StudentProfile | undefined };

export function StudentPage({ id, pedagogyWorkspacePreview }: PageProps): ReactElement {
  const profile = useStudentProfile(id);
  const previewReady = useAnimationPreviewDelay(PREVIEW_DELAY_MS);
  return (
    <div data-page-scroll="internal" className="flex h-full min-h-0 flex-col">
      <div className={styles.pageBody}>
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
  const askedSection = useBookLink(linkedSection, () => void setSection("financeiro"));
  const requestedSection =
    !showFinance && askedSection === "financeiro" ? OVERVIEW_SECTION : askedSection;
  const contract = useContractLink(showFinance);
  const { pedagogy, finance, hasPpt } = useStudentSectionData(id, {
    section: requestedSection,
    canViewFinance: showFinance,
    contractOpen: contract.open,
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
    id,
    profile,
    pedagogy,
    activeSection,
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
  const rail = { showFinance, disabled: registrationBusy, onContract: contract.show };
  return (
    <>
      <StudentSectionsView
        {...{
          profile,
          activeSection,
          activeTab,
          entranceComplete,
          navigate,
          header,
          rail,
          content,
        }}
      />
      <LinkedContract {...{ contract, profile, finance, navigate }} />
    </>
  );
}

function LinkedContract({
  contract,
  profile,
  finance,
  navigate,
}: {
  contract: ReturnType<typeof useContractLink>;
  profile: SectionsProps["profile"];
  finance: ReturnType<typeof useStudentSectionData>["finance"];
  navigate: (section: "financeiro") => void;
}): ReactElement | null {
  const [, setPlace] = useQueryStates({
    escolherTurma: parseAsString,
    material: parseAsString,
    matricula: parseAsString,
  });
  if (!contract.requested) return null;
  return (
    <StudentContractDialog
      contractId={contract.contractId}
      open={contract.open}
      profile={profile}
      summary={finance}
      onClose={contract.close}
      onFinance={() => {
        contract.close();
        navigate("financeiro");
      }}
      // The same addresses the lists use, answered by the financial section.
      onPlace={(id, place) => {
        contract.close();
        navigate("financeiro");
        void setPlace({
          matricula: id,
          escolherTurma: place === "class" ? "1" : null,
          material: place === "book" ? "vender" : null,
        });
      }}
    />
  );
}

/** `?material=` is answered by the financial section, even when the link does not name it. */
function useBookLink(linked: StudentSection, openFinance: () => void): StudentSection {
  const [material] = useQueryState("material");
  const unnamed = material !== null && linked === OVERVIEW_SECTION;
  const latest = useRef(openFinance);
  latest.current = openFinance;
  // Kept in the address: the section takes `material` away once it is answered.
  useEffect(() => {
    if (unnamed) latest.current();
  }, [unnamed]);
  return unnamed ? "financeiro" : linked;
}

/** `?detalhesContrato=1` opens the contract in force, and an id that very one, over whatever section the link names. */
function useContractLink(allowed: boolean): {
  open: boolean;
  /** Keeps the dialog mounted after the first request, so closing can play out. */
  requested: boolean;
  contractId: string | null;
  show: () => void;
  close: () => void;
} {
  const [value, setValue] = useQueryState("detalhesContrato");
  const open = allowed && Boolean(value);
  // What it was opened for stays while it closes.
  const [requested, setRequested] = useState(open ? value : null);
  if (open && requested !== value) setRequested(value);
  return {
    open,
    requested: requested !== null,
    contractId: requested === "1" ? null : requested,
    show: () => void setValue("1"),
    close: () => void setValue(null),
  };
}

function StudentSectionsView({
  profile,
  activeSection,
  activeTab,
  entranceComplete,
  navigate,
  header,
  rail,
  content,
}: {
  profile: StudentProfile | undefined;
  activeSection: StudentSection;
  activeTab: StudentSection;
  entranceComplete: boolean;
  navigate: ReturnType<typeof useStudentSectionNavigation>["navigate"];
  header: Omit<Parameters<typeof SectionsHeader>[0], "beside">;
  rail: Omit<Parameters<typeof StudentRail>[0], "showPlanning">;
  content: Parameters<typeof SectionContent>[0];
}): ReactElement {
  return (
    <div
      className={styles.sections}
      data-registration={activeSection === "cadastro" || undefined}
      data-finance={activeSection === "financeiro" || undefined}
      data-overview={activeSection === OVERVIEW_SECTION || undefined}
      data-ready={Boolean(profile) || undefined}
      data-entering={profile && !entranceComplete ? true : undefined}
    >
      <HeaderPlace>
        {(place) => (
          <RecordTabs
            orientation="vertical"
            value={activeTab}
            onValueChange={(value) => {
              const next = SECTIONS.find((item) => item === value);
              if (next) navigate(next);
            }}
          >
            <SectionsHeader {...header} beside={activeSection === "financeiro" ? place : null} />
            <StudentRail
              {...rail}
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
        )}
      </HeaderPlace>
    </div>
  );
}

function studentHeaderProps({
  id,
  profile,
  pedagogy,
  activeSection,
}: {
  id: string;
  profile: StudentProfile | undefined;
  pedagogy: ReturnType<typeof useStudentPedagogy>;
  activeSection: StudentSection;
}): Omit<Parameters<typeof SectionsHeader>[0], "beside"> {
  return {
    id,
    profile,
    canSchedule: pedagogy.data
      ? pedagogy.data.enrollments.some((row) => row.current)
      : (profile?.hasCurrentEnrollment ?? false),
    // The finance page has its own main action.
    quietAgenda: activeSection === "financeiro",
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
  id,
  profile,
  canSchedule,
  quietAgenda,
  beside,
}: {
  id: string;
  profile: StudentProfile | undefined;
  canSchedule: boolean;
  quietAgenda: boolean;
  /** What the section has to say on the line of the name. */
  beside: ReactNode;
}): ReactElement {
  return (
    <div className={styles.stickyHeader} data-beside={beside ? true : undefined}>
      <StudentIdentityHeader
        id={id}
        profile={profile}
        canSchedule={canSchedule}
        quietAgenda={quietAgenda}
      />
      {beside}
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
        <StudentFinance studentId={id} studentName={profile?.contact.fullName ?? ""} />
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
  quietAgenda,
}: {
  id: string;
  profile: StudentProfile | undefined;
  canSchedule: boolean;
  quietAgenda: boolean;
}): ReactElement {
  const arrival = useArrival(Boolean(profile));
  // Same request as the profile, so the photo does not land as a later, separate change.
  const photoPending = trpc.studentDocuments.photo.useQuery({ studentId: id }).isPending;
  const photoArrival = useArrival(Boolean(profile) && !photoPending);
  if (!profile) return <StudentIdentityLoading />;
  const hint = namesakeHint(profile.namesake);
  return (
    <DetailHeader
      size="sm"
      title={
        <span className={arrival}>
          {profile.contact.fullName}
          {hint && (
            <span className="block text-caption font-normal text-muted-foreground">{hint}</span>
          )}
        </span>
      }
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
              secondary={quietAgenda}
            />
          </div>
        </div>
      }
    />
  );
}

/** Everything after the name moves with its length, so the status and the action wait with it. */
function StudentIdentityLoading(): ReactElement {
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
    />
  );
}
