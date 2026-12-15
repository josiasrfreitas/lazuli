"use client";
import type { ReactElement } from "react";
import { HeartPulse, Info, Search, Users } from "lucide-react";
import { parseAsBoolean, useQueryState } from "nuqs";
import { Button, EmptyState, Input, SegmentedControl, SegmentedControlItem } from "@lazuli/ui";
import { cn } from "@lazuli/ui/lib/utils";
import motion from "~/features/catalog-blocks/motion.module.css";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { classViews, firstNumbersText, needsFollowUp } from "./class-model";
import { studentCount, type TeacherRecord } from "./format";
import { PanelError } from "./panel";
import { useTeacherMetrics } from "./queries";
import { anyEvidence, matchingStudents, type StudentGroup } from "./student-model";
import { StudentNames } from "./student-names";
import { StudentsLoading } from "./students-loading";
import { StudentsTable } from "./students-table";
import styles from "./page.module.css";

const BY_CLASS = "turma";
const SINGLE = "lista";

type Choices = {
  search: string;
  followUp: boolean;
  single: boolean;
  setSearch: (value: string) => void;
  setFollowUp: (value: boolean) => void;
  setSingle: (value: boolean) => void;
};

function useStudentChoices(): Choices {
  const [search, setSearch] = useQueryState("busca", { defaultValue: "" });
  const [followUp, setFollowUp] = useQueryState("acompanhar", parseAsBoolean.withDefault(false));
  const [single, setSingle] = useQueryState("lista", parseAsBoolean.withDefault(false));
  return {
    search,
    followUp,
    single,
    setSearch: (value) => void setSearch(value || null),
    setFollowUp: (value) => void setFollowUp(value || null),
    setSingle: (value) => void setSingle(value || null),
  };
}

/** Every student of the current classes: search, who to follow up and how to list them. */
export function StudentsSection({ id, back }: { id: string; back: string }): ReactElement {
  const metrics = useTeacherMetrics(id);
  const choices = useStudentChoices();
  if (metrics.isPending) return <StudentsLoading />;
  if (!metrics.data)
    return (
      <PanelError message={copyPt.couldNotLoadTheStudents} retry={() => void metrics.refetch()} />
    );
  if (metrics.data.students.length === 0)
    return (
      <EmptyState
        icon={<Users />}
        title={copyPt.noStudentInCurrentClasses}
        description={copyPt.studentsAppearWithAClass}
      />
    );
  return <CurrentStudents data={metrics.data} choices={choices} back={back} />;
}

function CurrentStudents({
  data,
  choices,
  back,
}: {
  data: TeacherRecord;
  choices: Choices;
  back: string;
}): ReactElement {
  const evidence = anyEvidence(data);
  // The follow-up filter is off the screen without evidence, so it cannot hide anyone either.
  const followUp = choices.followUp && evidence;
  const matching = matchingStudents(data.students, { search: choices.search, followUp });
  const groups = groupsOf(data, new Set(matching.map(({ id }) => id)));
  const shown = { data, groups, back };
  return (
    <div className={styles.section}>
      <StudentsToolbar data={data} choices={choices} evidence={evidence} found={matching.length} />
      {evidence ? (
        <StudentsTable {...shown} single={choices.single || data.classes.length === 1} />
      ) : (
        <>
          <p className={cn(styles.notice, motion.enter)}>
            <Info aria-hidden="true" /> {firstNumbersText(data)}
          </p>
          <StudentNames {...shown} />
        </>
      )}
    </div>
  );
}

/** The classes in the order of the Turmas section, without the ones nobody matched. */
function groupsOf(data: TeacherRecord, matching: ReadonlySet<string>): StudentGroup[] {
  return classViews(data)
    .map(({ row }) => ({
      row,
      students: data.students.filter(({ id }) => matching.has(id) && row.studentIds.includes(id)),
    }))
    .filter((group) => group.students.length > 0);
}

function StudentsToolbar({
  data,
  choices,
  evidence,
  found,
}: {
  data: TeacherRecord;
  choices: Choices;
  evidence: boolean;
  found: number;
}): ReactElement {
  const { search, followUp, single, setSearch, setFollowUp, setSingle } = choices;
  const total = data.students.length;
  const toFollowUp = data.students.filter((student) => needsFollowUp(student)).length;
  return (
    <div className={styles.toolbar}>
      <div className={styles.search}>
        <Input
          type="search"
          size="sm"
          leadingIcon={<Search aria-hidden="true" />}
          aria-label={copyPt.searchStudentByName}
          placeholder={copyPt.searchStudents}
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
      </div>
      {evidence && (toFollowUp > 0 || followUp) && (
        <Button
          size="sm"
          variant={followUp ? "primary" : "secondary"}
          aria-pressed={followUp}
          onClick={() => setFollowUp(!followUp)}
        >
          <HeartPulse aria-hidden="true" /> {copyPt.toFollowUpFilter} {toFollowUp}
        </Button>
      )}
      <span className={styles.count} aria-live="polite">
        {found < total ? formatMessage(copyPt.formatOf3, found, total) : studentCount(total)}
      </span>
      {evidence && data.classes.length > 1 && (
        <SegmentedControl
          size="sm"
          aria-label={copyPt.howToListStudents}
          value={single ? SINGLE : BY_CLASS}
          onValueChange={(value) => value && setSingle(value === SINGLE)}
        >
          <SegmentedControlItem value={BY_CLASS}>{copyPt.perClass}</SegmentedControlItem>
          <SegmentedControlItem value={SINGLE}>{copyPt.singleList}</SegmentedControlItem>
        </SegmentedControl>
      )}
    </div>
  );
}
