import { useRef, useState, type ReactElement, type ReactNode } from "react";

import Link from "next/link";

import type { RouterOutputs } from "@lazuli/api";
import { Button, Collapsible, CollapsibleContent, CollapsibleTrigger } from "@lazuli/ui";
import { exitRiskReasonLabels } from "@lazuli/validators";

import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import { riskName } from "~/features/class-formation/risk-names";
import { dateOnly, modes } from "~/features/class-formation/shared";
import { formatBRLFromCents, toDateOnlySaoPaulo } from "~/lib/format";
import { useStaffAccess } from "~/lib/staff-access-context";
import { trpc } from "~/lib/trpc";
import { fullDate } from "./model";
import { useReorder } from "./motion";

const RECENT = 5;
/** Undone from the notice, seconds after the decision. */
const AT_ONCE_MS = 60_000;

type Act = RouterOutputs["semesterOrganization"]["caseHistory"][number];

const LABELS = new Map<string, string>([
  // What the team decided about the place.
  ["CENTRAL_confirm", copyPt.confirmation],
  ["CENTRAL_unconfirm", copyPt.renewalActUnconfirmed],
  ["CENTRAL_move", copyPt.classSwapping],
  ["CENTRAL_undoMove", copyPt.renewalActUnmoved],
  ["CENTRAL_exit", copyPt.renewalActLeft],
  ["CENTRAL_completeExit", copyPt.renewalExitCompleted],
  ["CENTRAL_undoExit", copyPt.renewalActUnleft],
  ["CENTRAL_finish", copyPt.renewalActFinished],
  ["CENTRAL_stage", copyPt.setStage],
  ["CENTRAL_undo", copyPt.renewalActUndone],
  ["NOT_CONTINUING", copyPt.renewalActLeft],
  ["PUBLISHED", copyPt.renewalActPublished],
  ["CONFIRMED_CONTINUITY", copyPt.stayConfirmed],
  ["WITHDRAWN", copyPt.renewalPublicationUndone],
  ["REVISED", copyPt.revisedProposal],
  ["REQUIRES_REVIEW", copyPt.returnedForReview],
  ["REMOVED", copyPt.proposalWithdrawn],
  ["POSTPONED", copyPt.renewalActPostponed],
  ["INTAKE_PERIOD_CHANGED", copyPt.renewalActIntake],
  ["FORMATION_RESET", copyPt.classSetupRestarted],
  ["CONTINUITY", copyPt.renewalActContinuity],
  ["INDIVIDUAL_MOVE", copyPt.renewalActIndividual],
  // What the team wrote about the case.
  ["RISK", copyPt.signalledExitRisk],
  ["AGREEMENT", copyPt.linkedNegotiation],
  ["CHANGE_REQUEST", copyPt.registeredExchangeRequest],
  ["RETRACT_REQUEST", copyPt.requestForExchangeWithdrawn],
  ["SCHEDULE_RISK", copyPt.timeChangeRisk],
  ["CLASS_REASSIGNED", copyPt.newClassSet],
  ["CLASS_DISSOLVED", copyPt.classTerminated],
  ["BLOCK", copyPt.impeditionInTheClass],
  ["UNBLOCK", copyPt.impeditionSolved],
  ["CONTACT", copyPt.contactAttempt],
  ["HANDOFF", copyPt.referral2],
  ["NOTE", copyPt.teamObservation],
]);
const REVIEWS = new Map<string | null, string>([
  ["CONTINUES", copyPt.theRiskContinues],
  ["CHANGED", copyPt.theRiskHasChanged],
  ["RESOLVED", copyPt.riskSolved],
]);
const PROPOSED = new Set(["PROPOSED", "INHERITED", "CARRIED_FORWARD"]);

/** A change of track has its own mark: the same act may come from more than one place. */
export function actLabel({ kind, reassessment, proposal }: Act): string {
  if (proposal?.changeTrack) return copyPt.renewalActTrack;
  if (PROPOSED.has(kind))
    return proposal?.placed ? copyPt.renewalActPlaced : copyPt.proposalCreated;
  if (kind === "REVIEW") return REVIEWS.get(reassessment) ?? copyPt.reassessmentOfRisk;
  return LABELS.get(kind) ?? copyPt.revisedProposal;
}

const UNDOES = new Map([
  ["CENTRAL_unconfirm", "CENTRAL_confirm"],
  ["CENTRAL_undoMove", "CENTRAL_move"],
  ["CENTRAL_undoExit", "CENTRAL_exit"],
]);

function undoes(undo: Act, act: Act | undefined): boolean {
  if (!act?.kind.startsWith("CENTRAL_") || act.kind === "CENTRAL_undo") return false;
  return (
    (undo.kind === "CENTRAL_undo" || UNDOES.get(undo.kind) === act.kind) &&
    undo.recordedBy?.name === act.recordedBy?.name &&
    new Date(undo.createdAt).getTime() - new Date(act.createdAt).getTime() <= AT_ONCE_MS
  );
}

/** Newest first. A decision its author undid at once takes one line, not two. */
export function historyLines(acts: readonly Act[]): { act: Act; undone: boolean }[] {
  const lines: { act: Act; undone: boolean }[] = [];
  for (const act of acts) {
    const last = lines.at(-1);
    if (last && !last.undone && undoes(last.act, act))
      lines[lines.length - 1] = { act, undone: true };
    else lines.push({ act, undone: false });
  }
  return lines;
}

function FinanceTerms({ act, placementId }: { act: Act; placementId: string }): ReactElement {
  const { data, isPending } = trpc.semesterOrganization.caseFinance.useQuery({ id: placementId });
  const agreement = data?.agreements.find(({ id }) => id === act.renegotiationId);
  const renewal = data?.renewals.find(({ id }) => id === act.renewalId);
  let text: string = isPending ? copyPt.loadingNegotiation : copyPt.financialRecordsUnavailable;
  if (agreement)
    text = [
      agreement.reason,
      `${agreement.installmentCount}x ${formatBRLFromCents(agreement.newAmountCents)}`,
      fullDate(dateOnly(agreement.effectiveDate)),
    ].join(", ");
  if (renewal)
    text =
      copyPt.contractRenewed +
      (renewal.startsOn
        ? formatMessage(copyPt.formatOf, fullDate(dateOnly(renewal.startsOn)))
        : "") +
      (renewal.endsOn
        ? formatMessage(copyPt.formatUntil, fullDate(dateOnly(renewal.endsOn)))
        : "") +
      (renewal.monthlyAmountCents === null
        ? ""
        : formatMessage(copyPt.formatPerMonth, formatBRLFromCents(renewal.monthlyAmountCents)));
  return <p className="lz-arrive">{text}</p>;
}

/** The negotiation a record points at. Who may not see finance sees no sign of it. */
function Finance({
  act,
  placementId,
  studentId,
}: {
  act: Act;
  placementId: string;
  studentId: string;
}): ReactElement | null {
  const [open, setOpen] = useState(false);
  const allowed = useStaffAccess().can("contracts-receivables");
  if (!allowed || !(act.renewalId ?? act.renegotiationId)) return null;
  return (
    <div className="grid justify-items-start">
      {open && <FinanceTerms act={act} placementId={placementId} />}
      <span className="flex flex-wrap gap-x-3">
        <Button
          aria-expanded={open}
          className="min-h-0"
          onClick={() => setOpen(!open)}
          size="inline"
          variant="link"
        >
          {act.renewalId ? copyPt.consultRenewal : copyPt.consultRenegotiation}
        </Button>
        <Button
          className="min-h-0"
          nativeButton={false}
          render={<Link href={`/alunos/${studentId}?secao=financeiro`} />}
          size="inline"
          variant="link"
        >
          {copyPt.openFinancial}
        </Button>
      </span>
    </div>
  );
}

function outcomeLabel(kind: string): string {
  if (kind === "HANDOFF") return copyPt.agreed;
  return kind === "CHANGE_REQUEST" ? copyPt.reasonForTheExchange : copyPt.result;
}

type Detail = string | false | null | undefined;

function proposalDetails({ kind, proposal }: Act): Detail[] {
  if (!proposal || !(PROPOSED.has(kind) || kind === "REVISED")) return [];
  return [proposal.mode && modes[proposal.mode], proposal.notes];
}

function verbalDetail({ kind, verbalReport }: Act): Detail {
  if (kind !== "RISK" || verbalReport === null) return null;
  return verbalReport
    ? copyPt.theStudentOrFamilyMentionedThePossibilityOfLeaving
    : copyPt.noVerbalOutgoingManifestation;
}

/** What was written then. A record the system made alone has only its title. */
function detailsOf(act: Act): string[] {
  const reason = act.riskReason && exitRiskReasonLabels[act.riskReason];
  return [
    // The risk signalled with one click repeats its reason as the text.
    reason !== act.narrative && reason,
    act.narrative,
    ...act.risks.map((risk) => riskName(risk)),
    verbalDetail(act),
    act.healthScore !== null && `${copyPt.linkHealthWhenSignalingLabel} ${act.healthScore}`,
    act.nextOwner && `${copyPt.nextResponsible}: ${act.nextOwner}`,
    act.outcome && `${outcomeLabel(act.kind)}: ${act.outcome}`,
    ...proposalDetails(act),
  ].filter((text): text is string => Boolean(text));
}

function Entry({
  act,
  undone,
  children,
}: {
  act: Act;
  undone: boolean;
  children: ReactNode;
}): ReactElement {
  const day = toDateOnlySaoPaulo(new Date(act.createdAt));
  const details = detailsOf(act);
  return (
    <li className="lz-arrive grid gap-0.5" data-flip={act.id}>
      <p className="flex justify-between gap-3 text-foreground">
        <span>
          {undone ? formatMessage(copyPt.renewalActThenUndone, actLabel(act)) : actLabel(act)}
        </span>
        <time className="tabular-nums text-muted-foreground" dateTime={day}>
          {fullDate(day)}
        </time>
      </p>
      {act.recordedBy && <p translate="no">{act.recordedBy.name}</p>}
      {details.map((text) => (
        <p key={text} className="whitespace-pre-line wrap-anywhere">
          {text}
        </p>
      ))}
      {children}
    </li>
  );
}

/** Everything that happened to this proposal in one list: the decisions and what was written. */
export function PersonHistory({
  placementId,
  studentId,
}: {
  placementId: string;
  studentId: string;
}): ReactElement | null {
  const { data, isError, refetch } = trpc.semesterOrganization.caseHistory.useQuery({
    id: placementId,
  });
  if (isError && !data)
    return (
      <Button className="w-fit" onClick={() => void refetch()} size="inline" variant="link">
        {copyPt.tryLoadingAccompaniment}
      </Button>
    );
  if (!data || data.length === 0) return null;
  return <Acts acts={data} placementId={placementId} studentId={studentId} />;
}

function Acts({
  acts,
  placementId,
  studentId,
}: {
  acts: readonly Act[];
  placementId: string;
  studentId: string;
}): ReactElement {
  const list = useRef<HTMLDivElement>(null);
  const [all, setAll] = useState(false);
  const lines = historyLines(acts);
  useReorder(list, lines.map(({ act }) => act.id).join(","));
  const entries = lines.map(({ act, undone }) => (
    <Entry key={act.id} act={act} undone={undone}>
      <Finance act={act} placementId={placementId} studentId={studentId} />
    </Entry>
  ));
  const recent = <ul className="grid gap-2">{entries.slice(0, RECENT)}</ul>;
  return (
    <div ref={list} className="text-caption text-muted-foreground">
      {lines.length <= RECENT ? (
        recent
      ) : (
        <Collapsible onOpenChange={setAll} open={all}>
          {recent}
          <CollapsibleContent className="-mr-2" motion="height">
            {/* It scrolls in here, so a long history does not stretch the page. */}
            <ul className="scrollbar-subtle grid max-h-80 gap-2 overflow-y-auto pt-2 pr-2">
              {entries.slice(RECENT)}
            </ul>
          </CollapsibleContent>
          <CollapsibleTrigger
            render={<Button className="mt-3 w-fit" size="inline" variant="link" />}
          >
            {all ? copyPt.showFewerRecords : copyPt.viewAll2}
          </CollapsibleTrigger>
        </Collapsible>
      )}
    </div>
  );
}
