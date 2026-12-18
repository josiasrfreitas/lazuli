"use client";
import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import { trpc } from "~/lib/trpc";
import type { JSX as ReactJSX } from "react";
import Link from "next/link";
import { ArrowRight, CalendarDays } from "lucide-react";
import { Button } from "@lazuli/ui";
import { dateOnly, useOrganizationRefresh } from "~/features/class-formation/shared";
import { toDateOnlySaoPaulo } from "~/lib/format";
import type { ClassPlan, Placement, OrganizationBoard } from "~/features/class-formation/shared";
import { suggestedPlans, type OrganizationAction } from "./model";
import styles from "./organization.module.css";
import formation from "./formation.module.css";
import detail from "./review-detail.module.css";
import { StudentReviewDetail } from "./review-detail";
import { needsReviewDestination, reviewDestinationId, reviewPlanName } from "./review-group-model";
import { reviewClassHeading } from "./review-class-heading";

const MAX_PLAN_SUGGESTIONS = 5;
export type QueueProps = {
  board: OrganizationBoard;
  onAction: (action: OrganizationAction) => void;
  onSelect: (id: string | null, origin: HTMLElement) => void;
};
type WaitingLead = OrganizationBoard["waitingLeads"][number];
export function PendingStudent({
  row,
  board,
  ended,
  onAction,
  onSelect,
}: QueueProps & { row: Placement; ended: boolean }): ReactJSX.Element {
  const destinationId = row.publishedAt ? row.planId : reviewDestinationId(row);
  const needsDestination = !ended && needsReviewDestination(row);
  const choose = (planId?: string): void =>
    onAction(
      row.publishedAt
        ? { kind: "move", rows: [row], ...(planId ? { planId } : {}) }
        : { kind: "placement", studentId: row.studentId, row, ...(planId ? { planId } : {}) },
    );
  return (
    <div className={formation.panelScroll} data-formation-scroll="">
      <div className={formation.studentDetailBody}>
        <StudentReviewDetail
          board={board}
          row={row}
          readOnly={ended}
          onAction={onAction}
          planLink={
            destinationId && (
              <Button
                size="inline"
                variant="link"
                data-formation-focus="proposed"
                onClick={(event) => onSelect(destinationId, event.currentTarget)}
              >
                {copyPt.viewClass} <ArrowRight />
              </Button>
            )
          }
        >
          {needsDestination && (
            <StudentSuggestions suggestions={suggestedPlans(row, board)} choose={choose} />
          )}
        </StudentReviewDetail>
      </div>
    </div>
  );
}

function StudentSuggestions({
  suggestions,
  choose,
}: {
  suggestions: ClassPlan[];
  choose: (planId?: string) => void;
}): ReactJSX.Element {
  return (
    <section aria-label={copyPt.classOptions2}>
      <div className={detail.optionsHeading}>
        <h2 className={detail.sectionTitle}>
          <CalendarDays size={18} aria-hidden="true" /> {copyPt.classOptions2}
        </h2>
        {suggestions.length > 0 && (
          <span>
            {suggestions.length} {suggestions.length === 1 ? copyPt.option : copyPt.options}
          </span>
        )}
      </div>
      {suggestions.length === 0 ? (
        <p className={detail.empty}>{copyPt.noClassCompatibleWithTheExpectedStage}</p>
      ) : (
        <ul className={detail.optionList}>
          {suggestions.slice(0, MAX_PLAN_SUGGESTIONS).map((plan) => {
            const heading = reviewClassHeading(plan, reviewPlanName(plan));
            return (
              <li key={plan.id}>
                <div>
                  <p className={detail.optionTime}>{heading.title}</p>
                  <p className={detail.optionMeta}>
                    {[heading.schedule, heading.description].filter(Boolean).join(" · ")}
                  </p>
                </div>
                <Button
                  size="compact-responsive"
                  variant="secondary"
                  onClick={() => choose(plan.id)}
                  aria-label={formatMessage(
                    copyPt.formatReviewProposalFor,
                    [heading.title, heading.schedule, heading.description]
                      .filter(Boolean)
                      .join(" · "),
                  )}
                >
                  {copyPt.reviewAction} <ArrowRight />
                </Button>
              </li>
            );
          })}
        </ul>
      )}
      {suggestions.length > MAX_PLAN_SUGGESTIONS && (
        <Button size="compact-responsive" variant="link" onClick={() => choose()}>
          {copyPt.viewAll3} {suggestions.length} {copyPt.classes2} <ArrowRight />
        </Button>
      )}
    </section>
  );
}

export function PendingLead({
  lead,
  board,
  onSelect,
}: Pick<QueueProps, "board" | "onSelect"> & {
  lead: WaitingLead;
}): ReactJSX.Element {
  return (
    <>
      <div className={formation.panelScroll} data-formation-scroll="">
        <div className={formation.personSummary}>
          <p>{lead.allocationPendingReason}</p>
          <dl className={styles.facts}>
            <dt>{copyPt.interest2}</dt>
            <dd>
              {leadScheduleType(lead)} · {leadFormat(lead)}
            </dd>
          </dl>
          <LeadProposal lead={lead} board={board} onSelect={onSelect} />
          {!lead.allocationPlan && <LeadSuggestions lead={lead} board={board} />}
          {lead.notes && <p className={styles.small}>{lead.notes}</p>}
        </div>
      </div>
      <footer className={formation.panelFooter}>
        <Button size="sm" nativeButton={false} render={<Link href={`/interessados/${lead.id}`} />}>
          {copyPt.continueByLead} <ArrowRight size={14} />
        </Button>
      </footer>
    </>
  );
}

function leadScheduleType(lead: WaitingLead): string {
  if (lead.scheduleType === "PERSONALIZED") return "PPT";
  if (lead.scheduleType === "VIP") return "VIP";
  if (lead.scheduleType === "REGULAR") return copyPt.regular;
  return copyPt.formatToBeCombined;
}

function leadFormat(lead: WaitingLead): string {
  if (lead.format === "ONLINE") return copyPt.online;
  if (lead.format === "IN_PERSON") return copyPt.inPerson;
  return copyPt.formatToBeAgreed;
}

function LeadProposal({
  lead,
  board,
  onSelect,
}: {
  lead: WaitingLead;
  board: OrganizationBoard;
  onSelect: QueueProps["onSelect"];
}): ReactJSX.Element | null {
  if (!lead.allocationPlan) return null;
  return (
    <div className={styles.summary}>
      <strong>
        {copyPt.proposedClassLabel} {lead.allocationPlan.name}
      </strong>
      <p>
        {lead.allocationPlan.classId &&
        dateOnly(board.semester.startDate) <= toDateOnlySaoPaulo(new Date())
          ? copyPt.classIsOpenFinishTheEnrollmentOnTheLead
          : copyPt.interestRecordedStageDefinedLeadCanRegisteredAsStudent}
      </p>
      {lead.allocationPlan.semesterId === board.semester.id && (
        <Button
          size="sm"
          variant="secondary"
          data-formation-focus="proposed"
          onClick={(event) => onSelect(lead.allocationPlanId, event.currentTarget)}
        >
          {copyPt.viewProposedClass}
        </Button>
      )}
    </div>
  );
}

function LeadSuggestions({
  lead,
  board,
}: {
  lead: WaitingLead;
  board: OrganizationBoard;
}): ReactJSX.Element {
  const refresh = useOrganizationRefresh();
  const mutation = trpc.semesterOrganization.assignLeadInterest.useMutation({ onSuccess: refresh });
  const ended = dateOnly(board.semester.endDate) < toDateOnlySaoPaulo(new Date());
  const plans = board.plans
    .filter(
      (plan) =>
        plan.active &&
        (!lead.scheduleType || plan.scheduleType === lead.scheduleType) &&
        (!lead.format || plan.format === lead.format) &&
        (plan.scheduleType === "PERSONALIZED" || plan.sharedStageId === lead.stageId),
    )
    .toSorted(
      (left, right) =>
        Number(right.scheduleType === "PERSONALIZED") -
        Number(left.scheduleType === "PERSONALIZED"),
    );
  return (
    <section className={styles.suggestions}>
      <h3>{copyPt.linkInterestToAClass}</h3>
      {plans.map((plan) => (
        <Button
          key={plan.id}
          size="sm"
          variant="secondary"
          disabled={ended || mutation.isPending}
          onClick={() => mutation.mutate({ leadId: lead.id, planId: plan.id })}
        >
          {plan.name}
        </Button>
      ))}
      {plans.length === 0 && (
        <p className={styles.small}>{copyPt.noMatchingGangsLeadStaysOnHold}</p>
      )}
      {mutation.error && (
        <p role="alert" className="text-destructive">
          {mutation.error.message}
        </p>
      )}
    </section>
  );
}
