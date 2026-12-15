import type { RouterOutputs } from "@lazuli/api";

import { compactSchedule, dateOnly } from "~/features/class-organization/shared";
import { formatDateOnlyBR } from "~/lib/format";
import { formatMessage } from "../../../../i18n/format-message";
import copyPt from "../../../../i18n/pt";

export type ClassChoice = RouterOutputs["students"]["intakeOptions"]["classes"][number];

/** "Seg e qua · 18:00–19:00", every different time kept. */
export function scheduleText(choice: Pick<ClassChoice, "slots">): string {
  return choice.slots.length > 0
    ? compactSchedule(choice.slots as Parameters<typeof compactSchedule>[0])
    : copyPt.noRecurringTime;
}

export function stageText(choice: Pick<ClassChoice, "scheduleType" | "stageName">): string {
  return choice.scheduleType === "PERSONALIZED" ? "PPT" : choice.stageName;
}

function sameDetails(left: ClassChoice, right: ClassChoice): boolean {
  return (
    stageText(left) === stageText(right) &&
    left.teacherId === right.teacherId &&
    left.format === right.format &&
    scheduleText(left) === scheduleText(right)
  );
}

export type ClassName = {
  /** The schedule, or the code of the class when no detail tells it from its twin. */
  title: string;
  /** When it started, only for a class that has a twin. */
  mark: string;
  byCode: boolean;
};

/**
 * How a class is called in a list. The code never sits beside the details: it takes their place,
 * and only when two classes share stage, schedule, teacher and start date.
 */
export function classNameIn(choice: ClassChoice, choices: readonly ClassChoice[]): ClassName {
  const twins = choices.filter((item) => item.id !== choice.id && sameDetails(item, choice));
  if (twins.length === 0) return { title: scheduleText(choice), mark: "", byCode: false };
  const date = (item: ClassChoice): string => (item.startDate ? dateOnly(item.startDate) : "");
  const own = date(choice);
  if (!own || twins.some((item) => date(item) === own))
    return { title: choice.name, mark: "", byCode: true };
  return {
    title: scheduleText(choice),
    mark: formatMessage(
      choice.future ? copyPt.formatStartsOn2 : copyPt.formatStartedOn,
      formatDateOnlyBR(own),
    ),
    byCode: false,
  };
}

/** One line for the trail and the review: stage and schedule, or the code alone. */
export function classLine(choice: ClassChoice, choices: readonly ClassChoice[]): string {
  const { title, byCode } = classNameIn(choice, choices);
  return byCode ? title : `${stageText(choice)} · ${title}`;
}

export function enrolledText(choice: Pick<ClassChoice, "enrolled" | "future">): string {
  if (choice.future) return formatMessage(copyPt.formatInTheQueue, choice.enrolled);
  return choice.enrolled === 1 ? "1 aluno" : `${choice.enrolled} alunos`;
}
