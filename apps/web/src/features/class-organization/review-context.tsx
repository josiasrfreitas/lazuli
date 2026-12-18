"use client";
import copyPt from "../../i18n/pt";
import type { ReactElement } from "react";
import Link from "next/link";
import { Activity, ArrowUpRight, ClipboardList, TriangleAlert } from "lucide-react";
import { LOW_HEALTH_SCORE } from "@lazuli/domain";
import { Alert, AlertContent, AlertIcon, AlertTitle, Button } from "@lazuli/ui";
import { formatAttendancePercent, formatDateOnlyBR } from "~/lib/format";
import { useStaffAccess } from "~/lib/staff-access-context";
import { trpc } from "~/lib/trpc";
import { reviewBlockers } from "./review-model";
import type { ClassPlan, Placement } from "~/features/class-formation/shared";
import type { OrganizationAction } from "./model";
import styles from "./review-detail.module.css";

const score = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 });

export function ReviewMetrics({ row }: { row: Placement }): ReactElement {
  const health = trpc.students.health.useQuery({ id: row.studentId }, { staleTime: 60_000 });
  const value = health.data?.score ?? row.attention.healthScore;
  const { attendance, attendanceFlagged, gradeAverage, grades } = row.attention;
  return (
    <section className={styles.academic}>
      <h2 className={styles.sectionTitle}>
        <Activity size={17} aria-hidden="true" /> {copyPt.studentStatus}
      </h2>
      <dl className={styles.metrics}>
        <Metric
          label={copyPt.linkHealth}
          value={value}
          fallback={healthLabel(health.isPending, health.isError)}
          flag={value !== null && value < LOW_HEALTH_SCORE ? copyPt.needsAttention3 : undefined}
        />
        <Metric
          label={copyPt.meanStage}
          value={gradeAverage}
          fallback="Sem notas"
          flag={grades === "NEEDS_SUPPORT" ? copyPt.lowAverage : undefined}
        />
        <Metric
          label={copyPt.attendance3}
          value={attendance}
          format={formatAttendancePercent}
          fallback="Sem registros"
          flag={attendanceFlagged ? copyPt.lowFeminine : undefined}
        />
      </dl>
    </section>
  );
}

function healthLabel(pending: boolean, failed: boolean): string {
  if (pending) return copyPt.loadingProgress;
  return failed ? copyPt.unavailable : copyPt.noData;
}

function Metric({
  label,
  value,
  fallback,
  flag,
  format = (value) => score.format(value),
}: {
  label: string;
  value: number | null;
  format?: (value: number) => string;
  fallback: string;
  flag?: string | undefined;
}): ReactElement {
  return (
    <div>
      <dt>{label}</dt>
      <dd data-missing={value === null || undefined} data-flagged={Boolean(flag) || undefined}>
        {value === null ? fallback : format(value)}
        {flag && (
          <span className={styles.metricFlag}>
            <TriangleAlert size={12} aria-hidden="true" /> {flag}
          </span>
        )}
      </dd>
    </div>
  );
}

export function ReviewPending({
  row,
  historical,
  plan,
  onAction,
}: {
  row: Placement;
  historical: boolean;
  plan: ClassPlan | undefined;
  onAction: (action: OrganizationAction) => void;
}): ReactElement | null {
  if (row.declinedAt) return null;
  const blockers = reviewBlockers(row);
  if (blockers.length === 0) return null;
  const pendingLabel = row.publishedAt ? copyPt.allocationPendings : copyPt.beforeAllocating;
  const heading = historical ? copyPt.impeditionsInConsultation : pendingLabel;
  return (
    <Alert variant="warning" role="note">
      <AlertIcon>
        <ClipboardList />
      </AlertIcon>
      <AlertContent>
        <AlertTitle>{heading}</AlertTitle>
        <ul className={styles.blockers}>
          {blockers.map((reason) => (
            <li key={reason}>
              {reason}
              {reason === "Contrato termina na primeira metade do período" &&
                row.attention.coverageThrough && (
                  <span className={styles.evidence}>
                    {copyPt.coverageUpTo} {formatDateOnlyBR(row.attention.coverageThrough)}
                  </span>
                )}
              {!historical &&
                plan &&
                row.continuity !== "LEAVING" &&
                reason === "Docente pendente na data de entrada" &&
                (plan.classId ? (
                  <Button
                    size="compact-responsive"
                    variant="link"
                    nativeButton={false}
                    render={<Link href={`/turmas/${plan.classId}?acao=professor`} />}
                  >
                    {copyPt.assigningTeacher} <ArrowUpRight />
                  </Button>
                ) : (
                  <Button
                    size="compact-responsive"
                    variant="link"
                    onClick={() => onAction({ kind: "plan", plan })}
                  >
                    {copyPt.editClassTeacher}
                  </Button>
                ))}
            </li>
          ))}
        </ul>
      </AlertContent>
    </Alert>
  );
}

export type ProfileLinks = {
  profile: (params: Record<string, string>) => string;
  requested: (task: string) => string;
};
type ReviewLink = { label: string; href: string };

function contractAction(
  row: Placement,
  { profile, renewalId }: { profile: ProfileLinks["profile"]; renewalId: string | undefined },
): ReviewLink | null {
  if (renewalId)
    return {
      label: copyPt.reEnroll,
      href: profile({ secao: "financeiro", renovarContrato: renewalId }),
    };
  if (row.attention.contractStatus === "COVERED") return null;
  return row.lastContract || row.upcomingContract || row.contract
    ? { label: copyPt.checkContract, href: profile({ secao: "financeiro", detalhesContrato: "1" }) }
    : { label: copyPt.registerContract, href: profile({ criarContrato: "1" }) };
}

const academicDecisions = new Set([
  copyPt.pendingAcademicApproval,
  copyPt.confirmationOfPendingRepetence,
  copyPt.thePptPlanOrAssessmentChangedAfterPublication,
]);

function followUpLinks(
  row: Placement,
  { links: { profile, requested }, finance }: { links: ProfileLinks; finance: boolean },
): ReviewLink[] {
  const links: ReviewLink[] = [];
  if (
    row.sourceProgressId &&
    (row.attention.grades !== "SUFFICIENT" ||
      row.blockers.some((reason) => academicDecisions.has(reason)))
  )
    links.push({ label: copyPt.reviewGrades, href: requested("notas") });
  if (
    row.sourceEnrollmentId &&
    (row.attention.attendanceFlagged || row.attention.attendance === null)
  )
    links.push({ label: copyPt.checkAttendanceRecords, href: requested("presenca") });
  if (finance && needsMaterial(row))
    links.push({
      label: copyPt.checkMaterial,
      href: profile({ secao: "financeiro", material: "1" }),
    });
  return links;
}

/** The student has a contract whose material is still missing. */
function needsMaterial(row: Placement): boolean {
  return row.attention.materialMissing && Boolean(row.contract || row.lastContract);
}

/** The contract step for the student; `null` for a profile without contracts and receivables. */
export function useReviewContractLink(
  row: Placement,
  { links, enabled }: { links: ProfileLinks; enabled: boolean },
): ReviewLink | null {
  const finance = useStaffAccess().can("contracts-receivables");
  const summary = trpc.finance.studentSummary.useQuery(
    { studentId: row.studentId },
    {
      enabled:
        finance &&
        enabled &&
        row.attention.contractStatus !== "COVERED" &&
        Boolean(row.lastContract),
      staleTime: 60_000,
    },
  );
  if (!finance) return null;
  const renewal = summary.data?.pendingRenewals.find((item) => item.id === row.lastContract?.id);
  return contractAction(row, { profile: links.profile, renewalId: renewal?.id });
}

export function ReviewFollowUps({
  row,
  links,
  task,
}: {
  row: Placement;
  links: ProfileLinks;
  task: "turma" | "decisao" | "historico";
}): ReactElement {
  const historical = task === "historico";
  const finance = useStaffAccess().can("contracts-receivables");
  const financial = useReviewContractLink(row, { links, enabled: !historical });
  const actions = historical ? [] : profileActions(row, { links, financial, finance });
  const profileLabel = historical ? copyPt.viewProfileHistory : copyPt.openProfile;
  return (
    <section className={styles.followUps}>
      {actions.length > 0 && <h2 className={styles.sectionTitle}>{copyPt.inTheStudentProfile}</h2>}
      <div className={styles.profileLinks}>
        {actions.map(({ label, href }) => (
          <Button
            key={label}
            size="compact-responsive"
            variant="info"
            nativeButton={false}
            render={<Link href={href} />}
          >
            {label} <ArrowUpRight />
          </Button>
        ))}
        <Button
          size="compact-responsive"
          variant="link"
          nativeButton={false}
          render={
            <Link
              href={row.confirmation === "PRECONFIRMED" ? links.profile({}) : links.requested(task)}
            />
          }
        >
          {profileLabel} <ArrowUpRight />
        </Button>
      </div>
    </section>
  );
}

function profileActions(
  row: Placement,
  {
    links,
    financial,
    finance,
  }: { links: ProfileLinks; financial: ReviewLink | null; finance: boolean },
): ReviewLink[] {
  const actions = followUpLinks(row, { links, finance });
  if (financial) actions.unshift(financial);
  else if (finance && (row.exitRiskActive || row.continuity === "LEAVING"))
    actions.push({ label: copyPt.financialConsult, href: links.profile({ secao: "financeiro" }) });
  return actions;
}
