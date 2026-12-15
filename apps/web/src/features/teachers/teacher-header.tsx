import copyPt from "../../i18n/pt";
import type { ReactElement } from "react";
import type { RouterOutputs } from "@lazuli/api";
import { MoreHorizontal, Pencil } from "lucide-react";
import { DetailHeader, Badge, Button, Popover, PopoverContent, PopoverTrigger } from "@lazuli/ui";
import { TeacherPhoto } from "./teacher-photo";
import { HeaderFacts } from "./record/header-facts";
import styles from "./record/page.module.css";
import { TeacherStatus } from "./teacher-status";

const ISO_DATE_LENGTH = 10;

export function TeacherHeader({ teacher, onEdit, onDepart }: TeacherHeaderInput): ReactElement {
  const enabled = teacherHasAccess(teacher);
  return (
    <DetailHeader
      size="sm"
      leading={<TeacherPhoto id={teacher.id} name={teacher.name} />}
      title={teacher.name}
      metadata={
        <>
          <div className={styles.headerActions}>
            <TeacherStatus
              departure={teacher.teacherProfile?.departureDate}
              today={teacher.today}
            />
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={onEdit}
              aria-label={copyPt.editDetails}
              title={copyPt.editDetails}
            >
              <Pencil aria-hidden="true" />
            </Button>
            {!teacher.teacherProfile?.departureDate && <TeacherActions onDepart={onDepart} />}
          </div>
          <HeaderFacts id={teacher.id} />
          {/* Access is the rule: the header speaks only when it is missing. */}
          {!enabled && <Badge variant="destructive">{copyPt.noAccessToTheSystem}</Badge>}
        </>
      }
    />
  );
}

type TeacherActionsProps = { onDepart: () => void };
function TeacherActions(props: TeacherActionsProps): ReactElement {
  return (
    <Popover>
      <PopoverTrigger
        render={
          <Button variant="ghost" size="icon-sm" aria-label={copyPt.moreActionsOfTheTeacher} />
        }
      >
        <MoreHorizontal />
      </PopoverTrigger>
      <PopoverContent align="end">
        <Button variant="ghost" size="compact-responsive" onClick={props.onDepart}>
          {copyPt.endPerformance}
        </Button>
      </PopoverContent>
    </Popover>
  );
}

type TeacherHeaderInput = {
  teacher: RouterOutputs["teachers"]["profile"];
  onEdit: () => void;
  onDepart: () => void;
};

function teacherHasAccess(teacher: TeacherHeaderInput["teacher"]): boolean {
  return (
    teacher.isEnabled &&
    (teacher.role === "ADMIN" ||
      teacher.role === "SYSTEM_ADMIN" ||
      !teacher.teacherProfile?.departureDate ||
      teacher.teacherProfile.departureDate.toISOString().slice(0, ISO_DATE_LENGTH) > teacher.today)
  );
}
