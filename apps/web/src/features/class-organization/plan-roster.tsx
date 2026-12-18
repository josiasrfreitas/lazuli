"use client";
import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import { useState, type ReactElement } from "react";
import { Badge, SegmentedControl, SegmentedControlItem } from "@lazuli/ui";
import { ChevronRight } from "lucide-react";
import { StudentAvatar } from "~/components/student-avatar";
import { SelectControl } from "~/features/classes/form-controls";
import {
  rosterAttentionReasons,
  rosterRiskOptions,
  type AttentionReason,
} from "./attention-reasons";
import { confirmationLabels, confirmationVariants } from "./confirmation";
import { FormationReason } from "./formation-reason";
import { LeadItem } from "./formation-roster";
import type { OrganizationBoard, Placement } from "~/features/class-formation/shared";
import type { PanelPerson } from "./use-formation-navigation";
import styles from "./plan-roster.module.css";

type SelectPerson = (person: PanelPerson, origin: HTMLElement) => void;
const statuses = [
  ["all", copyPt.allMasculine],
  ["CONFIRMED", copyPt.confirmedInClass],
  ["PRECONFIRMED", copyPt.preConfirmed],
  ["BLOCKED", copyPt.continuityBlocked],
  ["PENDING", copyPt.toConfirm],
  ["risk", copyPt.atRisk],
] as const;
type Entry = { row: Placement; reasons: AttentionReason[]; risks: Set<string> };

function rosterEntry(row: Placement): Entry {
  const reasons = rosterAttentionReasons(row);
  const risks = new Set(reasons.flatMap((reason) => (reason.risk ? [reason.risk] : [])));
  return { row, reasons, risks };
}

function matchesStatus({ row, risks }: Entry, status: string): boolean {
  return status === "all" || (status === "risk" ? risks.size > 0 : row.confirmation === status);
}

function studentLineLabel(
  { row, reasons }: Entry,
  { stage, average }: { stage: string | false; average: string | undefined },
): string {
  return [
    formatMessage(copyPt.formatReview, row.studentName),
    stage,
    confirmationLabels[row.confirmation],
    average && formatMessage(copyPt.formatAverage2, average),
    ...reasons.map((reason) => reason.label),
  ]
    .filter(Boolean)
    .join(" · ");
}

function StudentLine({
  entry,
  showStage,
  onSelect,
}: {
  entry: Entry;
  showStage: boolean;
  onSelect: SelectPerson;
}): ReactElement {
  const { row, reasons } = entry;
  const blocked = row.confirmation === "BLOCKED";
  const attention = blocked ? reasons.filter((reason) => !reason.blocker) : reasons;
  const average = row.attention.gradeAverage?.toLocaleString("pt-BR", { maximumFractionDigits: 1 });
  const stage = row.stageName ?? copyPt.stageTbd;
  return (
    <li>
      <button
        type="button"
        className={styles.row}
        aria-label={studentLineLabel(entry, { stage: showStage && stage, average })}
        data-formation-focus={`person-${row.id}`}
        onClick={(event) => onSelect({ kind: "student", id: row.id }, event.currentTarget)}
      >
        <span className={styles.identity}>
          <StudentAvatar size="md" name={row.studentName} colorKey={row.studentId} />
          <span>
            <strong>{row.studentName}</strong>
            {showStage && <small>{stage}</small>}
          </span>
        </span>
        <span className={styles.status}>
          <StudentConfirmation entry={entry} />
        </span>
        <span className={styles.grade} data-low={entry.risks.has("lowGrade") || undefined}>
          <span className={styles.mobileLabel}>{copyPt.average} </span>
          {average ?? "—"}
        </span>
        <span className={styles.reasons} data-empty={attention.length === 0 || undefined}>
          {attention.length > 0
            ? attention.map((reason) => <FormationReason key={reason.risk} reason={reason} />)
            : "—"}
        </span>
        <ChevronRight className={styles.arrow} size={16} aria-hidden="true" />
      </button>
    </li>
  );
}

function StudentConfirmation({ entry }: { entry: Entry }): ReactElement {
  const status = entry.row.confirmation;
  const blockers = status === "BLOCKED" ? entry.reasons.filter((reason) => reason.blocker) : [];
  if (blockers.length > 0)
    return (
      <>
        {blockers.map((reason) => (
          <FormationReason key={reason.risk} reason={reason} />
        ))}
      </>
    );
  return <Badge variant={confirmationVariants[status]}>{confirmationLabels[status]}</Badge>;
}

const initialCriteria = { status: "all", risk: "all" };
type Criteria = typeof initialCriteria;

type RosterFilters = {
  forPlan: (id: string) => Criteria;
  update: (id: string, criteria: Criteria) => void;
};

export function usePlanRosterFilters(): RosterFilters {
  const [byPlan, setByPlan] = useState<Record<string, Criteria>>({});
  return {
    forPlan: (id: string) => byPlan[id] ?? initialCriteria,
    update: (id: string, criteria: Criteria) =>
      setByPlan((previous) => ({ ...previous, [id]: criteria })),
  };
}

export function PlanRoster({
  planId,
  filters,
  rows,
  leads,
  onSelect,
}: {
  planId: string;
  filters: RosterFilters;
  rows: Placement[];
  leads: OrganizationBoard["waitingLeads"];
  onSelect: SelectPerson;
}): ReactElement {
  const { status, risk: selectedRisk } = filters.forPlan(planId);
  const entries = rows.map((row) => rosterEntry(row));
  const riskOptions = rosterRiskOptions(entries);
  const risk = riskOptions.some((option) => option.value === selectedRisk) ? selectedRisk : "all";
  const showStage = new Set(rows.map((row) => row.stageId)).size > 1;
  const visible = entries.filter(
    (entry) =>
      matchesStatus(entry, status) &&
      (status !== "risk" || risk === "all" || entry.risks.has(risk)),
  );
  return (
    <div className={styles.roster}>
      <section aria-label={copyPt.classStudents}>
        <RosterHeader
          status={status}
          risk={risk}
          entries={entries}
          riskOptions={riskOptions}
          update={(criteria) => filters.update(planId, criteria)}
        />
        <span className="sr-only" role="status">
          {visible.length}{" "}
          {visible.length === 1 ? copyPt.studentOnTheList : copyPt.studentsOnTheList}
        </span>
        {visible.length > 0 ? (
          <>
            <div className={styles.columns} aria-hidden="true">
              <span>{copyPt.student}</span>
              <span>{copyPt.confirmation}</span>
              <span>{copyPt.average}</span>
              <span>{copyPt.attentionPoints}</span>
            </div>
            <ul className={styles.list}>
              {visible.map((entry) => (
                <StudentLine
                  key={entry.row.id}
                  entry={entry}
                  showStage={showStage}
                  onSelect={onSelect}
                />
              ))}
            </ul>
          </>
        ) : (
          <p className={styles.empty}>
            {rows.length > 0
              ? copyPt.noStudentCorrespondsToTheSelectedFilter
              : copyPt.noStudentProposedToThisClass}
          </p>
        )}
      </section>
      {leads.length > 0 && (
        <section aria-label={copyPt.leadsWithProposedClass}>
          <h2 className={styles.leadsTitle}>{copyPt.leadsWithProposedClass}</h2>
          {leads.map((lead) => (
            <LeadItem key={lead.id} lead={lead} onSelect={onSelect} />
          ))}
        </section>
      )}
    </div>
  );
}

function RosterHeader({
  status,
  risk,
  entries,
  riskOptions,
  update,
}: Criteria & {
  entries: Entry[];
  riskOptions: ReturnType<typeof rosterRiskOptions>;
  update: (criteria: Criteria) => void;
}): ReactElement {
  return (
    <header className={styles.header}>
      <h2>{copyPt.classStudents}</h2>
      <SegmentedControl
        value={status}
        size="sm"
        wrap
        aria-label={copyPt.filterClassStudents}
        onValueChange={(value) => {
          update({ status: value ?? "all", risk: "all" });
        }}
      >
        {statuses.map(([key, label]) => (
          <SegmentedControlItem key={key} value={key}>
            {label} · {entries.filter((entry) => matchesStatus(entry, key)).length}
          </SegmentedControlItem>
        ))}
      </SegmentedControl>
      {status === "risk" && (
        <div className={styles.riskFilter}>
          <SelectControl
            name="formation-roster-risk"
            label={copyPt.reasonForRisk}
            choices={riskOptions}
            value={risk}
            onChange={(value) => update({ status, risk: value })}
          />
        </div>
      )}
    </header>
  );
}
