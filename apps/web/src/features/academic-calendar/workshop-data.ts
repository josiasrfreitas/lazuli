import copyPt from "../../i18n/pt";
// Illustrative workshop data only. Never persisted or used for scheduling decisions.
export const MONTHS = [
  copyPt.january,
  copyPt.february,
  copyPt.march,
  copyPt.april,
  copyPt.may,
  copyPt.june,
  copyPt.july,
  copyPt.august,
  copyPt.september,
  copyPt.october,
  copyPt.november,
  copyPt.december,
];
export const WEEKDAYS = [
  copyPt.sun,
  copyPt.mon,
  copyPt.tue,
  copyPt.wed,
  copyPt.thu,
  copyPt.fri,
  copyPt.sat,
];
export function isoDay({ year, month, day }: { year: number; month: number; day: number }): string {
  return `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}
const MONTH_DAY_START = 5;
export function dayInfo(date: string): { kind: string; label: string; detail: string } {
  const md = date.slice(MONTH_DAY_START);
  if (md === "09-07")
    return {
      kind: "holiday",
      label: copyPt.independenceOfBrazil,
      detail: copyPt.noAcademicActivitiesNationalHoliday,
    };
  if (["02-02", "06-30", "08-03", "12-18"].includes(md))
    return {
      kind: "boundary",
      label: ["02-02", "08-03"].includes(md) ? copyPt.startOfTheSemester : copyPt.endOfTheSemester,
      detail: copyPt.limitOfTheAcademicPeriod,
    };
  if (md === "09-18")
    return {
      kind: "event",
      label: copyPt.culturalMeeting,
      detail: copyPt.value18002000IllustrativeEvent,
    };
  if ((md >= "02-02" && md <= "06-30") || (md >= "08-03" && md <= "12-18"))
    return {
      kind: "academic",
      label: copyPt.academicPeriod,
      detail: copyPt.classesAccordingToTheScheduleOfEachClass,
    };
  return {
    kind: "vacation",
    label: copyPt.academicHolidays,
    detail: copyPt.noRegularLessonsExtraAppointmentRequiresConfirmation,
  };
}
