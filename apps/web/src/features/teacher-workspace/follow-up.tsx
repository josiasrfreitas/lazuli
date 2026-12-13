"use client";
import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import { useDeferredValue, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import { Button, Tabs, TabsList, TabsPanel, TabsTab } from "@lazuli/ui";
import { trpc } from "~/lib/trpc";
import { OccurrenceForm } from "~/features/pedagogical-follow-up/occurrence-form";
import {
  EMPTY_LOG_FILTERS,
  OccurrenceLogToolbar,
  activeFilterCount,
  periodStart,
  type OccurrenceLogFilters,
} from "~/features/pedagogical-follow-up/occurrence-log-filters";
import {
  InterventionLogList,
  LogEmpty,
  LogPagination,
  OccurrenceLogList,
} from "~/features/pedagogical-follow-up/occurrence-log";
import { StudentPicker, type PickedStudent } from "~/features/pedagogical-follow-up/student-picker";
import { teacherFollowUpHref } from "~/features/pedagogical-follow-up/student-navigation";
import logStyles from "~/features/pedagogical-follow-up/occurrence-log.module.css";
import { TeacherPage, TeacherQueryState } from "./shared";
import { TeacherListLoading } from "./list-loading";

type Tab = "ocorrencias" | "intervencoes";

/** The teacher's occurrence log: find what was recorded, and record what happened. */
export function TeacherFollowUp(): ReactNode {
  const [tab, setTab] = useState<Tab>("ocorrencias");
  const [creating, setCreating] = useState<"picker" | PickedStudent | null>(null);
  const router = useRouter();
  const action = (
    <Button type="button" size="lg" onClick={() => setCreating("picker")}>
      <Plus aria-hidden="true" /> {copyPt.logIncident}
    </Button>
  );
  return (
    <TeacherPage
      title={copyPt.incidents}
      description={copyPt.whatYouRecordedLessonInterventionsYouAccompany}
      actions={<span className={logStyles.headerAction}>{action}</span>}
    >
      <Tabs value={tab} onValueChange={(value) => setTab(value as Tab)} variant="underline">
        <TabsList aria-label={copyPt.educationalRecords}>
          <TabsTab value="ocorrencias">{copyPt.incidents}</TabsTab>
          <TabsTab value="intervencoes">{copyPt.interventions}</TabsTab>
        </TabsList>
        <TabsPanel value="ocorrencias" className="pt-4">
          <OccurrencesTab onCreate={() => setCreating("picker")} />
        </TabsPanel>
        <TabsPanel value="intervencoes" className="pt-4">
          <InterventionsTab />
        </TabsPanel>
      </Tabs>
      <div className={logStyles.dockAction}>{action}</div>
      {creating === "picker" && (
        <StudentPicker
          onClose={() => setCreating(null)}
          onPick={(student) => setCreating(student)}
        />
      )}
      {creating !== null && creating !== "picker" && (
        <OccurrenceForm
          student={creating}
          onClose={() => setCreating(null)}
          onCreated={(id) =>
            router.push(teacherFollowUpHref(creating.id, { kind: "occurrence", id }))
          }
        />
      )}
    </TeacherPage>
  );
}

function occurrenceListInput(
  filters: OccurrenceLogFilters,
  { search, from }: { search: string; from: string | undefined },
): {
  search: string;
  page: number;
  category?: Exclude<OccurrenceLogFilters["category"], "">;
  status?: Exclude<OccurrenceLogFilters["status"], "">;
  classId?: string;
  from?: string;
} {
  return {
    search,
    page: filters.page,
    ...(filters.category ? { category: filters.category } : {}),
    ...(filters.status ? { status: filters.status } : {}),
    ...(filters.classId ? { classId: filters.classId } : {}),
    ...(from ? { from } : {}),
  };
}

function OccurrencesTab({ onCreate }: { onCreate: () => void }): ReactNode {
  const [filters, setFilters] = useState<OccurrenceLogFilters>(EMPTY_LOG_FILTERS);
  const search = useDeferredValue(filters.search);
  const classes = trpc.teacherWorkspace.classes.useQuery();
  const from = periodStart(filters.period);
  const query = trpc.occurrences.list.useQuery(occurrenceListInput(filters, { search, from }), {
    placeholderData: (previous) => previous,
  });
  const filtered = Boolean(filters.search) || activeFilterCount(filters) > 0;
  return (
    <div className="grid gap-4">
      <OccurrenceLogToolbar
        filters={filters}
        classes={(classes.data ?? []).map((row) => ({ id: row.id, name: row.name }))}
        onChange={(next) => setFilters((current) => ({ ...current, ...next, page: 1 }))}
      />
      <TeacherQueryState
        pending={query.isPending}
        error={query.error}
        retry={() => void query.refetch()}
        loading={<TeacherListLoading kind="links" label={copyPt.loadingIncidents} />}
      />
      {query.data && (
        <>
          <p className={logStyles.summary} aria-live="polite">
            {query.data.total === 1
              ? copyPt.value1Incident
              : formatMessage(copyPt.formatIncidents2, query.data.total)}
          </p>
          {query.data.total === 0 ? (
            <LogEmpty
              kind="occurrence"
              filtered={filtered}
              action={
                filtered ? undefined : (
                  <Button type="button" variant="secondary" onClick={onCreate}>
                    <Plus aria-hidden="true" /> {copyPt.logIncident}
                  </Button>
                )
              }
            />
          ) : (
            <OccurrenceLogList rows={query.data.rows} />
          )}
          <LogPagination
            page={filters.page}
            pageSize={query.data.pageSize}
            total={query.data.total}
            onPage={(page) => setFilters((current) => ({ ...current, page }))}
          />
        </>
      )}
    </div>
  );
}

function InterventionsTab(): ReactNode {
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const deferred = useDeferredValue(search);
  const query = trpc.interventions.list.useQuery(
    { search: deferred, page },
    { placeholderData: (previous) => previous },
  );
  return (
    <div className="grid gap-4">
      <OccurrenceLogToolbarSearch
        value={search}
        onChange={(value) => {
          setSearch(value);
          setPage(1);
        }}
      />
      <TeacherQueryState
        pending={query.isPending}
        error={query.error}
        retry={() => void query.refetch()}
        loading={<TeacherListLoading kind="links" label={copyPt.loadingInterventions} />}
      />
      {query.data &&
        (query.data.total === 0 ? (
          <LogEmpty kind="intervention" filtered={Boolean(search)} />
        ) : (
          <InterventionLogList rows={query.data.rows} />
        ))}
      {query.data && (
        <LogPagination
          page={page}
          pageSize={query.data.pageSize}
          total={query.data.total}
          onPage={setPage}
        />
      )}
    </div>
  );
}

function OccurrenceLogToolbarSearch({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}): ReactNode {
  return (
    <OccurrenceLogToolbar
      filters={{ ...EMPTY_LOG_FILTERS, search: value }}
      classes={[]}
      onChange={(next) => onChange(next.search ?? value)}
      searchOnly
    />
  );
}
