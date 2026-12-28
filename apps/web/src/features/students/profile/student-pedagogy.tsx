import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import type { ReactElement, ReactNode } from "react";
import { useQueryState } from "nuqs";
import Link from "next/link";
import {
  ArrowRight,
  GraduationCap,
  CalendarDays,
  FilePenLine,
  type LucideIcon,
} from "lucide-react";
import { Button } from "@lazuli/ui";
import { trpc } from "~/lib/trpc";
import { formatDateOnlyBR } from "~/lib/format";
import { useStudentPedagogy, type StudentProfile, type StudentEnrollment } from "./logic";
import { ProfileError } from "./profile-shared";
import {
  FollowUpPanel,
  useFollowUpOpening,
} from "~/features/pedagogical-follow-up/follow-up-panel";
import { PedagogyLoading } from "./student-loading";
import { EnrollmentHistory } from "./student-history";
import { OccurrenceClassContext } from "~/features/pedagogical-follow-up/occurrence-class";
import { classOutsideHeader } from "./pedagogy/stage-model";
import { PedagogyPanel } from "./pedagogy/pedagogy-panel";
import { ContractTerminationNotice } from "./contract-termination-notice";
import { chooseClassHref } from "~/features/continuity/class-links";
import { useIntakeAvailable } from "../new-student/intake-access";
import { StudentChooseClass } from "./student-choose-class";
import type { RouterOutputs } from "@lazuli/api";

type PedagogyProps = {
  query?: ReturnType<typeof useStudentPedagogy>;
  profile: StudentProfile;
  pedagogyWorkspacePreview?: ReactNode;
  latestTermination?: RouterOutputs["finance"]["studentSummary"]["latestTermination"] | undefined;
};

export function StudentPedagogySection(props: PedagogyProps): ReactElement {
  return props.query ? (
    <StudentPedagogyWithClasses {...props} query={props.query} />
  ) : (
    <StudentPedagogyWithQuery {...props} />
  );
}

function StudentPedagogyWithQuery(props: PedagogyProps): ReactElement {
  const query = useStudentPedagogy(props.profile.id);
  return <StudentPedagogyWithClasses {...props} query={query} />;
}

type LoadedProps = PedagogyProps & { query: ReturnType<typeof useStudentPedagogy> };

/** Records name their class in words here, or not at all when the header already says it. */
function StudentPedagogyWithClasses(props: LoadedProps): ReactElement {
  const enrollments = props.query.data?.enrollments ?? [];
  return (
    <OccurrenceClassContext value={({ id }) => classOutsideHeader(enrollments, id)}>
      <StudentPedagogyContent {...props} />
    </OccurrenceClassContext>
  );
}

function StudentPedagogyContent(props: LoadedProps): ReactElement {
  const { profile, pedagogyWorkspacePreview, query } = props;
  const id = profile.id;
  const [choosingClass] = useQueryState("definirTurma");
  if (query.isError) return <PedagogyError onRetry={() => void query.refetch()} />;
  // Choosing the first class has its own loading: there is no panel to come.
  if (query.isPending && choosingClass === "1") return <PedagogyLoading />;
  const history = query.data?.enrollments.filter((enrollment) => !enrollment.current);
  if (query.data && history && history.length === query.data.enrollments.length)
    return (
      <NoCurrentPedagogy
        profile={profile}
        history={history}
        today={query.data.today}
        latestTermination={props.latestTermination}
      />
    );
  return (
    <div className="grid min-w-0 gap-6">
      <ContractTerminationNotice termination={props.latestTermination} studentId={id} />
      <PedagogyPanel
        profile={profile}
        pedagogy={query.data}
        followUpPreview={pedagogyWorkspacePreview}
      />
      {query.data && history && (
        <EnrollmentHistory
          rows={history}
          today={query.data.today}
          studentId={id}
          studentName={profile.contact.fullName}
        />
      )}
    </div>
  );
}

function PedagogyError({ onRetry }: { onRetry: () => void }): ReactElement {
  return <ProfileError message={copyPt.couldNotLoadAcademicAccompaniment} onRetry={onRetry} />;
}

function NoCurrentPedagogy({
  profile,
  history,
  today,
  latestTermination,
}: {
  profile: StudentProfile;
  history: StudentEnrollment[];
  today: string;
  latestTermination: PedagogyProps["latestTermination"];
}): ReactElement {
  const opening = useFollowUpOpening();
  const upcoming = history
    .filter((row) => row.entryDate > today)
    .toSorted((left, right) => left.entryDate.localeCompare(right.entryDate))[0];
  return (
    <div className="flex min-h-full min-w-0 flex-col">
      <ContractTerminationNotice termination={latestTermination} studentId={profile.id} />
      <NoCurrentEnrollment
        upcoming={upcoming}
        hasHistory={history.some((row) => row.entryDate <= today)}
        studentId={profile.id}
        active={profile.contact.status === "ACTIVE"}
      />
      <FollowUpPanel
        student={{ id: profile.id, name: profile.contact.fullName }}
        canRecord={false}
        opening={opening}
      />
      <EnrollmentHistory
        rows={history}
        today={today}
        studentId={profile.id}
        studentName={profile.contact.fullName}
      />
    </div>
  );
}

function NoCurrentEnrollment({
  upcoming,
  hasHistory,
  studentId,
  active,
}: {
  upcoming?: StudentEnrollment | undefined;
  hasHistory: boolean;
  studentId: string;
  active: boolean;
}): ReactElement {
  const pending = trpc.students.pendingActions.useQuery(
    { id: studentId },
    { enabled: !upcoming && !hasHistory },
  );
  const placementPending =
    !upcoming && !hasHistory && pending.data?.items.find((item) => item.type === "PLACEMENT");
  const { Icon, title, description } = emptyEnrollmentContent({
    placementPending,
    upcoming,
    hasHistory,
  });
  if (!upcoming && !hasHistory && pending.isPending) return <PedagogyLoading />;
  return (
    <section
      aria-labelledby="enrollment-empty-title"
      className="flex flex-1 flex-col items-center justify-center gap-3 px-6 py-16 text-center"
    >
      <Icon aria-hidden="true" className="mb-2 size-12 text-icon" strokeWidth={1.5} />
      <h2
        id="enrollment-empty-title"
        className="font-display text-(length:--lz-text-h3) leading-(--lz-leading-h3) font-semibold text-heading"
      >
        {title}
      </h2>
      <p className="max-w-md text-sm leading-relaxed text-muted-foreground">{description}</p>
      {!upcoming && <ChooseClassAction {...{ hasHistory, studentId, active }} />}
    </section>
  );
}

/** The first class has its own step here; a returning student joins from the enrollment. */
function ChooseClassAction({
  hasHistory,
  studentId,
  active,
}: {
  hasHistory: boolean;
  studentId: string;
  active: boolean;
}): ReactElement | null {
  const intake = useIntakeAvailable();
  if (!hasHistory) return <StudentChooseClass studentId={studentId} />;
  return active ? (
    <Button
      nativeButton={false}
      render={<Link href={intake ? chooseClassHref(studentId) : "/turmas"} />}
    >
      {copyPt.chooseStudentClass} <ArrowRight aria-hidden="true" />
    </Button>
  ) : null;
}

function emptyEnrollmentContent({
  placementPending,
  upcoming,
  hasHistory,
}: {
  placementPending: { title: string; description: string } | false | undefined;
  upcoming: StudentEnrollment | undefined;
  hasHistory: boolean;
}): { Icon: LucideIcon; title: string; description: string } {
  if (placementPending)
    return {
      Icon: FilePenLine,
      title: placementPending.title,
      description: placementPending.description,
    };
  if (upcoming)
    return {
      Icon: CalendarDays,
      title: copyPt.nextSemesterIsAlreadyOnDate,
      description: formatMessage(
        copyPt.formatEnrollmentInClassStartsOnFromThatDateYou,
        upcoming.class.name,
        formatDateOnlyBR(upcoming.entryDate),
      ),
    };
  if (hasHistory)
    return {
      Icon: GraduationCap,
      title: copyPt.noEnrollmentInProgress2,
      description: copyPt.studentNotRegisteredForceHistoryRemainsNewEnrollmentStarts,
    };
  return {
    Icon: GraduationCap,
    title: copyPt.theAccompanimentBeginsWithTheEnrollment,
    description: copyPt.studentHasNotYetBeenEnrolledTheirPlaceHere,
  };
}
