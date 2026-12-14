"use client";
import copyPt from "../../i18n/pt";
import type { JSX } from "react";
import { CircleAlert, UserRound } from "lucide-react";
import { Button } from "@lazuli/ui";
import type { VisitViewProps } from "./visit-dialog";
import type { TeacherOption } from "./visit-conflict";
import styles from "./visit-dialog.module.css";

const MAX_SUGGESTIONS = 6;

type Notice = { tone: "error" | "hint"; text: string; extra?: string };

function errorNotice(text: string, noAlternative: boolean): Notice {
  return noAlternative
    ? { tone: "error", text, extra: copyPt.trialNoOtherTeacherFree }
    : { tone: "error", text };
}

function noticeFor({ state, validation, actions, availability }: VisitViewProps): Notice | null {
  const message = validation.selectionError || actions.errors.fields.schedule;
  const free = availability.availability;
  if (message) {
    return errorNotice(message, validation.teacherConflict && free?.free.length === 0);
  }
  if (state.kind !== "INTRODUCTION" || state.teacher || !availability.range) return null;
  if (!free) return null;
  if (free.free.length === 0) return { tone: "error", text: copyPt.trialNoTeacherFree };
  return { tone: "hint", text: "" };
}

function availableTeachers(availability: VisitViewProps["availability"]): TeacherOption[] {
  return availability.availability?.free ?? [];
}

/**
 * The reason a chosen time does not work, right under the time it is about, and who could take
 * it instead. Choosing a suggested teacher keeps the time and checks it again.
 */
export function VisitConflict(props: VisitViewProps): JSX.Element | null {
  const { state, actions, availability } = props;
  const notice = noticeFor(props);
  if (!notice) return null;
  const free = availableTeachers(availability);
  const shown = free.slice(0, MAX_SUGGESTIONS);
  return (
    <div
      key={notice.text || "suggestions"}
      role={notice.tone === "error" ? "alert" : "status"}
      className={styles.conflict}
      data-tone={notice.tone}
    >
      {notice.text && (
        <p className={styles.conflictText}>
          <CircleAlert aria-hidden="true" />
          <span>
            {notice.text}
            {notice.extra && <> {notice.extra}</>}
          </span>
        </p>
      )}
      {shown.length > 0 && (
        <div className={styles.suggestions}>
          <span>{state.teacher ? copyPt.trialOtherFreeTeachers : copyPt.trialFreeTeachers}</span>
          {shown.map((teacher) => (
            <Button
              key={teacher.id}
              type="button"
              size="sm"
              variant="secondary"
              disabled={actions.save.isPending}
              onClick={() => {
                state.setDirty(true);
                state.setTeacher(teacher);
                actions.errors.clear("schedule");
                actions.save.reset();
              }}
            >
              <UserRound aria-hidden="true" />
              {teacher.label}
            </Button>
          ))}
          {free.length > shown.length && <span>+{free.length - shown.length}</span>}
        </div>
      )}
    </div>
  );
}
