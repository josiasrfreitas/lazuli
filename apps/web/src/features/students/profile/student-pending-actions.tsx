"use client";
import copyPt from "../../../i18n/pt";
import { useState, type ReactElement } from "react";
import Link from "next/link";
import { useQueryState } from "nuqs";
import {
  ArrowRight,
  CircleCheck,
  FilePenLine,
  FileText,
  FolderOpen,
  RefreshCw,
  UsersRound,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { RouterOutputs } from "@lazuli/api";
import { Button, InlineSkeleton, cn, useArrival } from "@lazuli/ui";
import { trpc } from "~/lib/trpc";
import { placementHref } from "../../continuity/class-links";
import { NewStudentDialog, type IntakeStep } from "../new-student/new-student-dialog";
import type { useStudentPedagogy } from "./logic";
import styles from "./student-pending.module.css";
import { useIntakeAvailable } from "../new-student/intake-access";

type PendingAction = RouterOutputs["students"]["pendingActions"]["items"][number];
type Intent = RouterOutputs["semesterOrganization"]["studentIntent"];
const DATE_ONLY_LENGTH = 10;
type Props = {
  studentId: string;
  pedagogy: ReturnType<typeof useStudentPedagogy>;
  onNavigate: (section: "cadastro") => void;
};

export function StudentPendingActions({ studentId, pedagogy, onNavigate }: Props): ReactElement {
  const query = trpc.students.pendingActions.useQuery({ id: studentId });
  const intentions = trpc.semesterOrganization.studentIntent.useQuery({ studentId });
  const [step, setStep] = useState<IntakeStep | null>(null);
  const [createContract, setCreateContract] = useQueryState("criarContrato");
  const intake = useIntakeAvailable();
  const utils = trpc.useUtils();
  const ready = [query.data, intentions.data, pedagogy.data].every(Boolean);
  const failed = [query.isError, intentions.isError, pedagogy.isError].some(Boolean);
  const { items, destinations, count, requestedContract } = pendingContent({
    items: query.data?.items,
    enrollments: pedagogy.data?.enrollments.length,
    intentions: intentions.data,
    today: pedagogy.data?.today,
    ready,
    createContract: intake ? createContract : null,
  });
  const settled = [ready, failed].some(Boolean);
  const arrival = useArrival(ready);
  const closeIntake = (): void => {
    setStep(null);
    void setCreateContract(null);
  };
  const refresh = (): void => {
    closeIntake();
    void Promise.all([
      utils.students.invalidate(),
      utils.finance.invalidate(),
      utils.semesterOrganization.invalidate(),
      utils.dashboard.invalidate(),
    ]);
  };
  return (
    <section className={styles.panel} aria-labelledby="student-pending-title">
      <PendingHeader count={count} ready={ready} arrival={arrival} />
      <PendingFeedback
        ready={ready}
        failed={failed}
        empty={count === 0}
        arrival={arrival}
        retry={() => void Promise.all([query.refetch(), intentions.refetch(), pedagogy.refetch()])}
      />
      {settled && (
        <PendingActionList
          items={items}
          destinations={destinations}
          arrival={arrival}
          nextPeriod={awaitsNextPeriod(query.data)}
          onContinue={intake ? setStep : null}
          onNavigate={onNavigate}
        />
      )}
      <NewStudentDialog
        open={step !== null || requestedContract}
        initialStep={step ?? (requestedContract ? "contract" : "student")}
        existingStudentId={studentId}
        onOpenChange={(open) => {
          if (!open) closeIntake();
        }}
        onCreated={refresh}
      />
    </section>
  );
}

/** Whether the student's placement or intake points to the next period. */
function awaitsNextPeriod(data: RouterOutputs["students"]["pendingActions"] | undefined): boolean {
  return Boolean(data?.futurePlacement || data?.undatedIntake);
}

function PendingHeader({
  count,
  ready,
  arrival,
}: {
  count: number;
  ready: boolean;
  arrival: string | undefined;
}): ReactElement {
  return (
    <header className={styles.heading}>
      <h2 id="student-pending-title">{copyPt.pendingItems}</h2>
      {ready && count > 0 && <span className={arrival}>{count}</span>}
    </header>
  );
}

function pendingContent({
  items,
  enrollments,
  intentions,
  today,
  ready,
  createContract,
}: {
  items: PendingAction[] | undefined;
  enrollments: number | undefined;
  intentions: Intent | undefined;
  today: string | undefined;
  ready: boolean;
  createContract: string | null;
}): {
  items: PendingAction[];
  destinations: Intent;
  count: number;
  requestedContract: boolean;
} {
  const visible = visibleActions(items ?? [], enrollments ?? 0, intentions ?? []);
  const destinations = (intentions ?? []).filter(
    ({ semester, placement }) =>
      !placement.declinedAt &&
      placement.plan &&
      // The next class of who already studies here is on the enrollment card once it is agreed.
      !(placement.sourceEnrollmentId && placement.confirmedAt) &&
      (!placement.publishedAt ||
        (today && semester.startDate.toISOString().slice(0, DATE_ONLY_LENGTH) > today)),
  );
  return {
    items: visible,
    destinations,
    count: visible.length + destinations.length,
    requestedContract:
      ready && createContract === "1" && visible.some((item) => item.type === "CONTRACT"),
  };
}

export function visibleActions(
  items: PendingAction[],
  ...[enrollments, intentions]: [number, Intent]
): PendingAction[] {
  const hasDestination =
    enrollments > 0 || intentions.some(({ placement }) => !placement.declinedAt && placement.plan);
  const hasPlacement = items.some((item) => item.type === "PLACEMENT");
  return items.filter(
    (item) =>
      (item.type === "CONTRACT" || item.type === "DOCUMENTS" || !hasDestination) &&
      !(item.type === "CLASS_ALLOCATION" && (hasPlacement || item.blockedBy.length > 0)),
  );
}

function PendingActionList({
  items,
  destinations,
  arrival,
  nextPeriod,
  onContinue,
  onNavigate,
}: {
  items: PendingAction[];
  destinations: Intent;
  arrival: string | undefined;
  nextPeriod: boolean;
  /** `null` when the profile may not run the intake: the work stays listed, without action. */
  onContinue: ((step: IntakeStep) => void) | null;
  onNavigate: (section: "cadastro") => void;
}): ReactElement {
  return (
    <ul className={styles.list}>
      {items.map((item, index) => (
        <li
          key={item.id}
          className={cn(styles.item, arrival)}
          data-first={index === 0 || undefined}
        >
          <RegistrationWork
            item={item}
            nextPeriod={nextPeriod}
            onContinue={onContinue}
            onNavigate={onNavigate}
          />
        </li>
      ))}
      {destinations.map(({ semester, placement }, index) => (
        <li
          key={placement.id}
          className={cn(styles.item, arrival)}
          data-first={(items.length === 0 && index === 0) || undefined}
        >
          <WorkRow
            icon={UsersRound}
            title={
              placement.publishedAt || placement.confirmedAt
                ? copyPt.newClassConfirmed
                : copyPt.confirmProposedClass
            }
            detail={`${placement.plan?.name} · ${semester.name}`}
            action={placement.publishedAt ? copyPt.viewClass : copyPt.viewProposal}
            href={placementHref({ id: placement.id, semesterId: semester.id })}
          />
        </li>
      ))}
    </ul>
  );
}

function RegistrationWork({
  item,
  nextPeriod,
  onContinue,
  onNavigate,
}: {
  item: PendingAction;
  nextPeriod: boolean;
  onContinue: ((step: IntakeStep) => void) | null;
  onNavigate: (section: "cadastro") => void;
}): ReactElement {
  if (item.type === "DOCUMENTS")
    return (
      <WorkRow
        icon={FolderOpen}
        title={item.title}
        detail={item.description}
        action={item.action.label}
        onClick={() => onNavigate("cadastro")}
      />
    );
  if (item.action.type === "OPEN_LEAD")
    return (
      <WorkRow
        icon={FilePenLine}
        title={item.title}
        detail="Defina o estágio antes de escolher a turma"
        action={item.action.label}
        href={`/interessados/${item.action.resourceId}`}
      />
    );
  const allocation = item.type === "CLASS_ALLOCATION";
  return (
    <WorkRow
      icon={allocation ? UsersRound : FileText}
      title={registrationTitle({ allocation, nextPeriod })}
      detail={registrationDetail({ allocation, blocked: item.blockedBy.length > 0, nextPeriod })}
      action={allocation ? copyPt.setClass : copyPt.createContract}
      disabled={item.blockedBy.length > 0 || onContinue === null}
      onClick={() => onContinue?.(allocation ? "pedagogy" : "contract")}
    />
  );
}

function registrationTitle(input: { allocation: boolean; nextPeriod: boolean }): string {
  if (!input.allocation) return copyPt.createFirstContract;
  return input.nextPeriod ? copyPt.setNextSemesterClass : copyPt.setFirstClass;
}

function registrationDetail(input: {
  allocation: boolean;
  blocked: boolean;
  nextPeriod: boolean;
}): string {
  const { allocation, blocked, nextPeriod } = input;
  if (!allocation) return copyPt.unregisteredCommercialConditions;
  if (blocked) return copyPt.waitingForThePlacementTestResult;
  return nextPeriod ? copyPt.expectedEntryWithoutDefinedClass : copyPt.studentEntryStillUndestined;
}

type WorkRowProps = {
  icon: LucideIcon;
  title: string;
  detail: string;
  action: string;
  href?: string;
  onClick?: () => void;
  disabled?: boolean;
  warning?: boolean;
};
function WorkRow({
  icon: Icon,
  title,
  detail,
  action,
  href,
  onClick,
  disabled,
  warning,
}: WorkRowProps): ReactElement {
  const content = (
    <>
      <span className={styles.icon} data-warning={warning}>
        <Icon aria-hidden="true" />
      </span>
      <span className={styles.identity}>
        <strong>{title}</strong>
        <span>{detail}</span>
      </span>
      <span className={styles.action} aria-hidden="true">
        <ArrowRight aria-hidden="true" />
      </span>
    </>
  );
  if (href)
    return (
      <Link href={href} className={styles.row} title={action}>
        {content}
      </Link>
    );
  return (
    <button
      type="button"
      className={styles.row}
      title={action}
      disabled={disabled}
      onClick={onClick}
    >
      {content}
    </button>
  );
}

function PendingFeedback({
  ready,
  failed,
  empty,
  arrival,
  retry,
}: {
  ready: boolean;
  failed: boolean;
  empty: boolean;
  arrival: string | undefined;
  retry: () => void;
}): ReactElement | null {
  if (failed)
    return (
      <div className={styles.feedback} role="alert">
        <p>{copyPt.unableToUpdateAllToDos}</p>
        <Button variant="secondary" size="sm" onClick={retry}>
          <RefreshCw aria-hidden="true" />
          {copyPt.tryAgain2}
        </Button>
      </div>
    );
  if (!ready) return <PendingLoading />;
  if (!empty) return null;
  return (
    <div className={cn(styles.empty, arrival)}>
      <CircleCheck aria-hidden="true" />
      <h3>{copyPt.nothingHangingAroundHere}</h3>
      <p>{copyPt.allRightWithTheEntranceAndTheStudentsClass}</p>
    </div>
  );
}

/** One row with the geometry of real work: the first pending item takes its exact place. */
function PendingLoading(): ReactElement {
  return (
    <div className={styles.list} role="status" aria-busy="true">
      <span className="sr-only">{copyPt.checkingForLooseEnds}</span>
      <div className={styles.row} data-loading="true" aria-hidden="true">
        <span className={styles.icon}>
          <InlineSkeleton shape="block" className="size-4" />
        </span>
        <span className={styles.identity}>
          <strong>
            <InlineSkeleton className="w-44 max-w-full" />
          </strong>
          <span>
            <InlineSkeleton className="w-64 max-w-full" />
          </span>
        </span>
      </div>
    </div>
  );
}
