"use client";
import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import { exitRiskReasonLabels } from "@lazuli/validators";
import { useState, type ReactElement } from "react";
import { ArrowUpRight, MessageSquarePlus } from "lucide-react";
import Link from "next/link";
import { Button } from "@lazuli/ui";
import type { RouterOutputs } from "@lazuli/api";
import { formatBRLFromCents, formatDateOnlyBR } from "~/lib/format";
import { useStaffAccess } from "~/lib/staff-access-context";
import { trpc } from "~/lib/trpc";
import { hasFormationSignal } from "@lazuli/domain";
import { CaseForm } from "./case-form";
import { dateOnly, useOrganizationRefresh } from "~/features/class-formation/shared";
import type { Placement } from "~/features/class-formation/shared";
import type { ProfileLinks } from "./review-context";
import styles from "./review-detail.module.css";

type Event = RouterOutputs["semesterOrganization"]["caseHistory"][number];
const titles: Record<string, string> = {
  RISK: copyPt.signalledExitRisk,
  AGREEMENT: copyPt.linkedNegotiation,
  CHANGE_REQUEST: copyPt.registeredExchangeRequest,
  RETRACT_REQUEST: copyPt.requestForExchangeWithdrawn,
  SCHEDULE_RISK: copyPt.timeChangeRisk,
  CLASS_REASSIGNED: copyPt.newClassSet,
  CLASS_DISSOLVED: copyPt.classTerminated,
  BLOCK: copyPt.impeditionInTheClass,
  UNBLOCK: copyPt.impeditionSolved,
  CONTACT: copyPt.contactAttempt,
  HANDOFF: copyPt.referral2,
  REVIEW: copyPt.reassessmentOfRisk,
  NOTE: copyPt.teamObservation,
  PUBLISHED: copyPt.publicationOfTheLink,
};
const outcomes: Record<string, string> = {
  CONTINUES: copyPt.theRiskContinues,
  CHANGED: copyPt.theRiskHasChanged,
  RESOLVED: copyPt.riskSolved,
};
const stamp = new Intl.DateTimeFormat("pt-BR", {
  dateStyle: "short",
  timeStyle: "short",
  timeZone: "America/Sao_Paulo",
});

export function CaseTimeline({
  row,
  editable,
  links,
}: {
  row: Placement;
  editable: boolean;
  links: ProfileLinks;
}): ReactElement | null {
  const [open, setOpen] = useState(false);
  const refresh = useOrganizationRefresh();
  const history = trpc.semesterOrganization.caseHistory.useQuery({ id: row.id });
  const active = hasFormationSignal(row);
  const canRecord = editable && active;
  if (!active && !history.isError && !history.data?.length) return null;
  return (
    <section className={styles.history} aria-label={copyPt.teamMonitoring}>
      <div className={styles.timelineHeading}>
        <h2 className={styles.sectionTitle}>{copyPt.teamMonitoring}</h2>
        {canRecord && (
          <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>
            <MessageSquarePlus />
            {copyPt.registerIntervention}
          </Button>
        )}
      </div>
      <TimelineEntries
        history={history}
        id={row.id}
        links={links}
        retry={() => void history.refetch()}
      />
      {canRecord && open && (
        <CaseForm
          id={row.id}
          semesterId={row.semesterId}
          version={row.version}
          hasRequest={row.continuity === "CHANGE"}
          hasRisk={row.exitRiskActive || row.continuity === "LEAVING"}
          description={row.studentName}
          mode="intervention"
          financeHref={links.profile({ secao: "financeiro" })}
          onClose={() => setOpen(false)}
          onSaved={refresh}
        />
      )}
    </section>
  );
}

const RECENT_EVENT_COUNT = 3;
type TimelineProps = { id: string; links: ProfileLinks };
function TimelineEntries({
  id,
  links,
  history,
  retry,
}: TimelineProps & {
  retry: () => void;
  history: {
    data: Event[] | undefined;
    isPending: boolean;
    isError: boolean;
  };
}): ReactElement {
  if (history.isPending) return <p role="status">{copyPt.loadingAccompanimentProgress}</p>;
  if (history.isError)
    return (
      <Button size="sm" variant="link" onClick={retry}>
        {copyPt.tryLoadingAccompaniment}
      </Button>
    );
  if (!history.data?.length)
    return <p className={styles.emptyHistory}>{copyPt.noRecordedInterventionForThisBond}</p>;
  const recent = history.data.slice(0, RECENT_EVENT_COUNT);
  const earlier = history.data.slice(RECENT_EVENT_COUNT);
  const renderEvent = (item: Event): ReactElement => (
    <TimelineItem key={item.id} id={id} item={item} links={links} />
  );
  return (
    <>
      <ol className={styles.timeline}>{recent.map((item) => renderEvent(item))}</ol>
      {earlier.length > 0 && (
        <details className={styles.earlierEvents}>
          <summary>
            {copyPt.previousHistory}
            {earlier.length})
          </summary>
          <ol className={styles.timeline}>{earlier.map((item) => renderEvent(item))}</ol>
        </details>
      )}
    </>
  );
}

function verbalDescription(verbal: boolean | null): string {
  if (verbal === null) return copyPt.verbalManifestationNotReportedInTheRecord;
  return verbal
    ? copyPt.theStudentOrFamilyMentionedThePossibilityOfLeaving
    : copyPt.noVerbalOutgoingManifestation;
}

function TimelineItem({ item, id, links }: TimelineProps & { item: Event }): ReactElement {
  return (
    <li>
      <h3>{(item.reassessment && outcomes[item.reassessment]) || titles[item.kind]}</h3>
      <small>
        {item.recordedBy?.name ?? copyPt.authorNotInformed} ·{" "}
        <time dateTime={item.createdAt.toISOString()}>{stamp.format(item.createdAt)}</time>
      </small>
      {item.riskReason && (
        <p>
          {copyPt.reasonForExitRiskLabel} {exitRiskReasonLabels[item.riskReason]}
        </p>
      )}
      <p>{item.narrative}</p>
      {item.kind === "RISK" && <p>{verbalDescription(item.verbalReport)}</p>}
      {item.healthScore !== null && (
        <small>
          {copyPt.linkHealthWhenSignalingLabel} {item.healthScore}
        </small>
      )}
      <InterventionOutcome item={item} />
      <NegotiationReference item={item} id={id} links={links} />
    </li>
  );
}

/** The negotiation a case points at is the student's contract; without it the link is absent. */
function NegotiationReference({ item, id, links }: FinancialProps): ReactElement | null {
  const finance = useStaffAccess().can("contracts-receivables");
  if (!finance || !(item.renewalId || item.renegotiationId)) return null;
  return <FinancialReference item={item} id={id} links={links} />;
}

function InterventionOutcome({ item }: { item: Event }): ReactElement {
  const outcomeLabel = item.kind === "HANDOFF" ? copyPt.agreed : copyPt.result;
  return (
    <>
      {item.nextOwner && (
        <p>
          <strong>{copyPt.nextResponsible}</strong> · {item.nextOwner}
        </p>
      )}
      {item.outcome && (
        <p>
          <strong>
            {item.kind === "CHANGE_REQUEST" ? copyPt.reasonForTheExchange : outcomeLabel}
          </strong>{" "}
          · {item.outcome}
        </p>
      )}
    </>
  );
}

type FinancialProps = TimelineProps & { item: Event };
function FinancialReference({ item, id, links }: FinancialProps): ReactElement {
  const [open, setOpen] = useState(false);
  return (
    <details onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>{item.renewalId ? copyPt.consultRenewal : copyPt.consultRenegotiation}</summary>
      {open && <FinancialTerms id={id} item={item} />}
      <Button
        size="sm"
        variant="link"
        nativeButton={false}
        render={<Link href={links.profile({ secao: "financeiro" })} />}
      >
        {copyPt.openFinancial} <ArrowUpRight />
      </Button>
    </details>
  );
}

function FinancialTerms({ id, item }: Pick<FinancialProps, "id" | "item">): ReactElement {
  const records = trpc.semesterOrganization.caseFinance.useQuery({ id });
  if (records.isPending) return <p>{copyPt.loadingNegotiation}</p>;
  if (records.isError)
    return (
      <Button size="sm" variant="link" onClick={() => void records.refetch()}>
        {copyPt.tryAgain2}
      </Button>
    );
  const agreement = records.data.agreements.find((entry) => entry.id === item.renegotiationId);
  if (agreement)
    return (
      <>
        <p>{agreement.reason}</p>
        <p>
          {agreement.installmentCount} {copyPt.installmentSOf}{" "}
          {formatBRLFromCents(agreement.newAmountCents)}
        </p>
        <small>
          {agreement.actorName} {copyPt.bulletDurationIn}{" "}
          {formatDateOnlyBR(dateOnly(agreement.effectiveDate))}
        </small>
      </>
    );
  const renewal = records.data.renewals.find((entry) => entry.id === item.renewalId);
  if (!renewal) return <p>{copyPt.financialRecordsUnavailable}</p>;
  return (
    <p>
      {copyPt.contractRenewed}
      {renewal.startsOn &&
        formatMessage(copyPt.formatOf, formatDateOnlyBR(dateOnly(renewal.startsOn)))}
      {renewal.endsOn &&
        formatMessage(copyPt.formatUntil, formatDateOnlyBR(dateOnly(renewal.endsOn)))}
      {renewal.monthlyAmountCents !== null &&
        formatMessage(copyPt.formatPerMonth, formatBRLFromCents(renewal.monthlyAmountCents))}
    </p>
  );
}
