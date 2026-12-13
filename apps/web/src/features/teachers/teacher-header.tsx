import copyPt from "../../i18n/pt";
import type { ReactElement } from "react";
import type { RouterOutputs } from "@lazuli/api";
import { Check, Mail, MoreHorizontal, Pencil, X } from "lucide-react";
import { DetailHeader, Badge, Button, Popover, PopoverContent, PopoverTrigger } from "@lazuli/ui";
import { TeacherPhoto } from "./teacher-photo";
import styles from "./teacher-overview.module.css";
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
          <div className={styles.teacherActions}>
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
          <span className={styles.email} title={teacher.email}>
            <Mail aria-hidden="true" />
            <span>{teacher.email}</span>
          </span>
          <Badge
            variant={enabled ? "success" : "destructive"}
            title={enabled ? copyPt.accessToTheEnabledSystem : copyPt.accessToDisabledSystem}
          >
            <span className={styles.access}>
              {enabled ? <Check aria-hidden="true" /> : <X aria-hidden="true" />}
              <span className={styles.accessLabel}>{copyPt.accessToTheSystem}</span>
              <span className="sr-only">{enabled ? " habilitado" : " desabilitado"}</span>
            </span>
          </Badge>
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
