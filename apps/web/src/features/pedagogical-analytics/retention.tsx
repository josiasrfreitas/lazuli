import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import type { ReactElement, ReactNode } from "react";
import { useState } from "react";
import { normalizeSearch } from "@lazuli/domain";
import { Button, Checkbox, Input, Popover, PopoverContent, PopoverTrigger } from "@lazuli/ui";
import { ChevronDown } from "lucide-react";
import { formatDateOnlyBR } from "~/lib/format";
import { QueryNotice } from "../finance-analytics/query-notice";
import { ChartLayout } from "./controls";
import { Dropdown } from "./dropdown";
import { groupLabels, percentage, rate, periodLabel, type Group, type Period } from "./model";
import {
  ageLabels,
  useRetentionData,
  type AgeBand,
  type RetentionData,
  type QueryState,
  type Option,
  type Series,
} from "./retention-data";
import { Card, Columns, Composition, Departure } from "./retention-panels";
import { History } from "./retention-history";
import { type Scenario, scenarios } from "./retention-demo";
import styles from "./pedagogical.module.css";
import { useStaffAccess } from "~/lib/staff-access-context";

function Teachers({
  options,
  selected,
  change,
  status,
}: {
  options: Option[];
  selected: string[];
  change: (ids: string[]) => void;
  status: ReactNode;
}): ReactElement {
  const [search, setSearch] = useState("");
  const names = options
    .filter((option) => selected.includes(option.id))
    .map((option) => option.label);
  const matches = options.filter((option) =>
    normalizeSearch(option.label).includes(normalizeSearch(search)),
  );
  return (
    <div className={styles.field}>
      <span>{copyPt.teacher2}</span>
      <Popover
        onOpenChange={(open) => {
          if (!open) setSearch("");
        }}
      >
        <PopoverTrigger
          render={<Button size="sm" variant="secondary" />}
          aria-label={formatMessage(copyPt.formatTeacher, names.join(", ") || copyPt.allMasculine)}
        >
          {names.length > 2
            ? formatMessage(copyPt.formatSelected, names.length)
            : names.join(", ") || copyPt.allMasculine}
          <ChevronDown aria-hidden="true" />
        </PopoverTrigger>
        <PopoverContent size="md" align="start" aria-label={copyPt.filterTeachers}>
          <Input
            aria-label={copyPt.searchTeacher}
            placeholder={copyPt.searchTeacher}
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          {status ?? (
            <div className={styles.teacherList}>
              {matches.map((option) => (
                <label key={option.id}>
                  <Checkbox
                    checked={selected.includes(option.id)}
                    onCheckedChange={(checked) =>
                      change(
                        checked
                          ? [...selected, option.id]
                          : selected.filter((id) => id !== option.id),
                      )
                    }
                  />
                  {option.label}
                </label>
              ))}
              {matches.length === 0 && <p>{copyPt.noTeacherFound2}</p>}
            </div>
          )}
          {selected.length > 0 && (
            <Button variant="text" size="sm" onClick={() => change([])}>
              {copyPt.clearSelection}
            </Button>
          )}
        </PopoverContent>
      </Popover>
    </div>
  );
}

type RetentionProps = {
  period: Period;
  periods: Period[];
  today: string;
  demo: boolean;
  scenario: Scenario;
  select: (id: string) => void;
  expanded: boolean;
};

/** Without teacher performance the school and age cuts remain; the teacher one is left out. */
const SCHOOL_AND_AGE_LABELS = { school: groupLabels.school, age: groupLabels.age } as Record<
  Group,
  string
>;

/**
 * The cuts of the retention charts. Grouping or filtering by teacher ranks teachers, which is
 * teacher performance; the demo comparison starts on that cut only for a profile that has it.
 */
function useRetentionFilters({ demo, scenario }: { demo: boolean; scenario: Scenario }): {
  byTeacher: boolean;
  group: Group;
  setGroup: (group: Group) => void;
  teacherIds: string[];
  setTeacherIds: (ids: string[]) => void;
  age: AgeBand | "all";
  setAge: (age: AgeBand | "all") => void;
} {
  const byTeacher = useStaffAccess().can("teacher-performance");
  const comparison = demo && scenario === "compare" && byTeacher;
  const [group, setGroup] = useState<Group>(comparison ? "teacher" : "school");
  const [teacherIds, setTeacherIds] = useState<string[]>(comparison ? ["Bia", "João"] : []);
  const [age, setAge] = useState<AgeBand | "all">(comparison ? "12 a 17 anos" : "all");
  return { byTeacher, group, setGroup, teacherIds, setTeacherIds, age, setAge };
}

export function RetentionSection(props: RetentionProps): ReactElement {
  const { period, periods, today, demo, scenario, select, expanded } = props;
  const { byTeacher, group, setGroup, teacherIds, setTeacherIds, age, setAge } =
    useRetentionFilters({ demo, scenario });
  const [through, setThrough] = useState(today);
  const cutoff = through || today;
  const data = useRetentionData({
    filters: { group, teacherIds, age },
    period,
    periods,
    today,
    cutoff,
    demo,
    scenario,
  });
  const grouped = group !== "school";
  return (
    <>
      <div className={styles.controls}>
        <Dropdown
          label={copyPt.groupBy}
          value={group}
          options={byTeacher ? groupLabels : SCHOOL_AND_AGE_LABELS}
          change={setGroup}
        />
        {byTeacher && (
          <Teachers
            options={data.teachers}
            selected={teacherIds}
            change={setTeacherIds}
            status={
              !demo && !data.teachersQuery.data ? (
                <QueryNotice
                  failed={data.teachersQuery.isError}
                  retry={() => void data.teachersQuery.refetch()}
                />
              ) : null
            }
          />
        )}
        <Dropdown label={copyPt.ageRange} value={age} options={ageLabels} change={setAge} />
        {demo && (
          <small className={styles.demoCaption}>
            {copyPt.demonstration} {scenarios[scenario]}
          </small>
        )}
      </div>
      <div className={styles.retention} data-grouped={grouped}>
        <ChartLayout chartIndex={2}>
          <DepartureCard period={period} data={data} grouped={grouped} />
          <CompositionCard period={period} data={data} grouped={grouped} />
          <HistoryCard period={period} data={data} grouped={grouped} select={select} />
          <RenewalCard
            period={period}
            data={data}
            grouped={grouped}
            select={select}
            today={today}
            through={through}
            setThrough={setThrough}
          />
          <DetailCard
            key={String(expanded)}
            expanded={expanded}
            cutoff={cutoff}
            data={data}
            grouped={grouped}
            select={select}
          />
        </ChartLayout>
      </div>
    </>
  );
}

type CardProps = { period: Period; data: RetentionData; grouped: boolean };
type SelectTurn = { select: (id: string) => void };

function waiting(query: QueryState): ReactElement {
  return (
    <div className={styles.waiting}>
      <QueryNotice failed={query.isError} retry={query.refetch} />
    </div>
  );
}
function DepartureCard({ period, data, grouped }: CardProps): ReactElement {
  return (
    <Card
      lead
      title={copyPt.schoolDepartures}
      help={formatMessage(
        copyPt.formatStudentsWhoCompletedAndLeftTheSchoolInThe,
        period.previous,
        period.period,
        period.previous,
      )}
    >
      {data.current ? (
        <Columns series={data.current} grouped={grouped}>
          {(item) => (
            <Departure
              item={item}
              hasHistory={data.hasHistory}
              historyFailed={data.historyQuery.isError}
            />
          )}
        </Columns>
      ) : (
        waiting(data.currentQuery)
      )}
    </Card>
  );
}
function CompositionCard({ period, data, grouped }: CardProps): ReactElement {
  return (
    <Card
      title={copyPt.whoRemainedAndWhoArrived}
      help={formatMessage(
        copyPt.formatTheBaselineIncludesStudentsWhoCompletedRetentionCountsThose,
        period.previous,
        period.period,
      )}
    >
      {data.current ? (
        <Columns series={data.current} grouped={grouped}>
          {(item) => <Composition row={item.current} />}
        </Columns>
      ) : (
        waiting(data.currentQuery)
      )}
    </Card>
  );
}
const RATE_STEP = 5;
function HistoryCard({ period, data, grouped, select }: CardProps & SelectTurn): ReactElement {
  const { current } = data;
  const historicalRows = (current ?? []).flatMap((item) => item.history);
  const maxRate = Math.max(
    RATE_STEP,
    ...historicalRows.map(
      (row) => RATE_STEP * Math.ceil((rate(row.exited, row.base) ?? 0) / RATE_STEP),
    ),
  );
  const maxExits = Math.max(1, ...historicalRows.map((row) => row.exited));
  return (
    <Card
      title={copyPt.periodExit}
      help="Em cada virada, as barras contam saídas registradas de alunos do semestre anterior. A linha divide as saídas pela base desse semestre. A variação compara a taxa à da virada imediatamente anterior."
    >
      {data.hasHistory && current ? (
        <Columns series={current} grouped={grouped}>
          {(item) => (
            <History
              rows={item.history}
              selected={period.id}
              select={select}
              maximum={maxExits}
              rateMaximum={maxRate}
            />
          )}
        </Columns>
      ) : (
        waiting(data.historyQuery)
      )}
    </Card>
  );
}
type RenewalCardProps = CardProps &
  SelectTurn & {
    today: string;
    through: string;
    setThrough: (value: string) => void;
  };

function RenewalCard(props: RenewalCardProps): ReactElement {
  const { period, data, grouped, select, today, through, setThrough } = props;
  const cutoff = through || today;
  const cutoffSource = cutoff === today ? data.historyQuery : data.cutoffQuery;
  const { renewalSeries } = data;
  return (
    <Card
      title={copyPt.whoRenewedTheContract}
      help={formatMessage(
        copyPt.formatTheBaselineCountsEachStudentWithAContractExpiring,
        period.period,
      )}
    >
      <label className={styles.field}>
        {copyPt.renewalsTo}
        <input
          type="date"
          max={today}
          value={through}
          onChange={(event) => {
            if (event.target.validity.valid) setThrough(event.target.value);
          }}
        />
      </label>
      {renewalSeries ? (
        <Columns series={renewalSeries} grouped={grouped}>
          {(item) => (
            <>
              <div className={styles.renewed}>
                <strong>{percentage(item.current.renewed, item.current.due)}</strong>
              </div>
              <p>
                {item.current.due
                  ? formatMessage(
                      copyPt.formatOfStudentsWithContractsExpiringInRenewedBy,
                      item.current.renewed,
                      item.current.due,
                      period.period,
                      formatDateOnlyBR(cutoff),
                    )
                  : formatMessage(
                      copyPt.format0StudentsWithContractsExpiringInBy,
                      period.period,
                      formatDateOnlyBR(cutoff),
                    )}
              </p>
              {data.hasRenewalHistory ? (
                <History
                  rows={item.history}
                  selected={period.id}
                  select={select}
                  maximum={100}
                  renewal
                />
              ) : (
                waiting(cutoffSource)
              )}
            </>
          )}
        </Columns>
      ) : (
        waiting(cutoffSource)
      )}
    </Card>
  );
}
function DetailCard({
  data,
  grouped,
  select,
  expanded,
  cutoff,
}: Omit<CardProps, "period"> & SelectTurn & { expanded: boolean; cutoff: string }): ReactElement {
  const { current, renewalSeries } = data;
  return (
    <details className={styles.detail} open={expanded}>
      <summary>{copyPt.checkingBasesAndCriteria}</summary>
      <p>{copyPt.theTeacherHolderEndSemesterDestinationOpeningSemesterDestination}</p>
      <p>{copyPt.withoutEnrollmentDestinationCurrentContractOrKeepsOutcomeOpen}</p>
      <p>{copyPt.theHighLevelEmphasisComparesTurnedUnderReviewCoordination}</p>
      {data.hasHistory && current ? (
        <Columns series={current} grouped={grouped}>
          {(item) => (
            <Detail
              item={item}
              renewals={renewalSeries?.find((series) => series.groupId === item.groupId)}
              cutoff={cutoff}
              select={select}
            />
          )}
        </Columns>
      ) : (
        waiting(data.historyQuery)
      )}
    </details>
  );
}
function Detail({
  item,
  renewals,
  cutoff,
  select,
}: {
  item: Series;
  renewals: Series | undefined;
  cutoff: string;
  select: (id: string) => void;
}): ReactElement {
  const byPeriod = new Map(renewals?.history.map((term) => [term.id, term]));
  const row = item.current;
  return (
    <>
      <p>
        {row.terminated} {copyPt.byContractualTerminationWithSeparator}{" "}
        {row.exited - row.terminated} {copyPt.otherExitsRecorded}
        {row.exited > 0 &&
          formatMessage(
            copyPt.formatNoReasonProvidedOn,
            row.exited,
            row.exited === 1 ? copyPt.exit2 : copyPt.exits2,
          )}
      </p>
      <div className={styles.tableWrap}>
        <table>
          <caption>{copyPt.valuesPerTurn}</caption>
          <thead>
            <tr>
              <th>{copyPt.transition}</th>
              <th>{copyPt.base}</th>
              <th>{copyPt.exits}</th>
              <th>{copyPt.retained}</th>
              <th>{copyPt.noConfirmation}</th>
              <th>
                {copyPt.renewedExpiredBy} {formatDateOnlyBR(cutoff)}
              </th>
            </tr>
          </thead>
          <tbody>
            {item.history.map((term) => (
              <tr key={term.id}>
                <th>
                  <button onClick={() => select(term.id)}>{periodLabel(term)}</button>
                </th>
                <td>{term.base}</td>
                <td>{term.exited}</td>
                <td>{term.base - term.exited - term.pending}</td>
                <td>{term.pending}</td>
                <td>
                  {byPeriod.has(term.id)
                    ? `${byPeriod.get(term.id)?.renewed} / ${byPeriod.get(term.id)?.due}`
                    : copyPt.unavailable}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
