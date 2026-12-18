import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import type { ClassPlan } from "~/features/class-formation/shared";
import { compactSchedule } from "~/features/class-formation/shared";

type HeadingPlan = Pick<
  ClassPlan,
  "scheduleType" | "stageName" | "stageCode" | "teacherName" | "slots"
>;

export function reviewClassHeading(
  plan: HeadingPlan,
  name: string,
): { title: string; schedule?: string; description: string } {
  const schedule = compactSchedule(plan.slots, "long") || copyPt.timetableToSet;
  const teacher = plan.teacherName ?? copyPt.teacherTbd;
  const stage = plan.stageName ?? plan.stageCode ?? copyPt.stageTbd;
  const ppt = plan.scheduleType === "PERSONALIZED";
  const suffix = / · \d+$/u.exec(name)?.[0] ?? "";
  return {
    title: (ppt ? "PPT" : stage) + suffix,
    schedule,
    description: ppt ? formatMessage(copyPt.formatStageByStudent, teacher) : teacher,
  };
}
