import copyPt from "../../i18n/pt";
import { TeacherFormationRisk } from "./formation-risk";
import type { JSX as ReactJSX } from "react";
import type { RouterOutputs } from "@lazuli/api";
import { Badge, Tabs, TabsList, TabsTab, TabsPanel } from "@lazuli/ui";
import { StudentFollowUp } from "~/features/pedagogical-follow-up/student-follow-up";
import { StudentPlanning } from "~/features/stage-planning/student-planning";
import { PlanningWorkspace } from "~/features/stage-planning/workspace";
import { TeacherStudentGrades } from "~/features/assessments/teacher/student-grades";
import { formatDateOnlyBR } from "~/lib/format";

type StudentDetail = RouterOutputs["teacherWorkspace"]["student"];
type Attendance = StudentDetail["attendance"][number];

export function TeacherStudentTabs({
  detail,
  id,
  tab,
  onTab,
  onLesson,
}: {
  detail: StudentDetail;
  id: string;
  tab: string;
  onTab: (value: string) => void;
  onLesson: (id: string) => void;
}): ReactJSX.Element {
  return (
    <Tabs value={tab} onValueChange={onTab} variant="underline">
      <TabsList aria-label={copyPt.studentSections}>
        <TabsTab value="acompanhamento">{copyPt.track2}</TabsTab>
        <TabsTab value="aulas">{copyPt.lessons}</TabsTab>
        {detail.current && (
          <>
            <TabsTab value="planejamento">{copyPt.plan2}</TabsTab>
            <TabsTab value="notas">{copyPt.grades}</TabsTab>
          </>
        )}
      </TabsList>
      <TabsPanel value="acompanhamento">
        <div className="grid gap-4 pt-4">
          {detail.current && <TeacherFormationRisk studentId={id} name={detail.name} />}
          <StudentFollowUp studentId={id} studentName={detail.name} canRecord={detail.current} />
        </div>
      </TabsPanel>
      <TabsPanel value="aulas">
        <AttendanceList rows={detail.attendance} onLesson={onLesson} />
      </TabsPanel>
      {detail.current && (
        <>
          <TabsPanel value="planejamento">
            <StudentPlanningPanels detail={detail} id={id} />
          </TabsPanel>
          <TabsPanel value="notas">
            <TeacherStudentGrades studentId={id} />
          </TabsPanel>
        </>
      )}
    </Tabs>
  );
}

function AttendanceList({
  rows,
  onLesson,
}: {
  rows: Attendance[];
  onLesson: (id: string) => void;
}): ReactJSX.Element {
  return (
    <div className="mt-4 divide-y divide-border rounded-lg border border-border bg-card">
      {rows.map((row) => (
        <AttendanceRow key={row.id} row={row} onLesson={onLesson} />
      ))}
      {rows.length === 0 && (
        <p className="p-6 text-sm text-muted-foreground">
          {copyPt.youHavenTRegisteredAnyLessonsStudentYet}
        </p>
      )}
    </div>
  );
}

function AttendanceRow({
  row,
  onLesson,
}: {
  row: Attendance;
  onLesson: (id: string) => void;
}): ReactJSX.Element {
  return (
    <button
      type="button"
      className="flex w-full items-center justify-between gap-4 p-4 text-left hover:bg-muted"
      onClick={() => onLesson(row.sessionId)}
    >
      <span className="text-sm">
        {formatDateOnlyBR(row.date)} · {row.className}
      </span>
      <Badge variant={row.status === "PRESENT" ? "success" : "neutral"}>
        {row.status === "PRESENT" ? copyPt.present : copyPt.absence}
      </Badge>
    </button>
  );
}

function StudentPlanningPanels({
  detail,
  id,
}: {
  detail: StudentDetail;
  id: string;
}): ReactJSX.Element {
  return (
    <div className="grid min-w-0 gap-6 pt-4">
      {detail.classes
        .filter((group) => group.scheduleType !== "PERSONALIZED")
        .map((group) => (
          <PlanningWorkspace key={group.id} classId={group.id} />
        ))}
      {detail.classes.some((group) => group.scheduleType === "PERSONALIZED") && (
        <StudentPlanning studentId={id} />
      )}
      {detail.classes.length === 0 && (
        <p className="text-sm text-muted-foreground">
          {copyPt.seeThePlanningAtYourAssignedMeetings}
        </p>
      )}
    </div>
  );
}
