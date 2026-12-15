"use client";

import {
  useState,
  useSyncExternalStore,
  type Dispatch,
  type FormEvent,
  type SetStateAction,
} from "react";
import { usePathname, useRouter } from "next/navigation";
import type { CalendarView } from "@lazuli/ui";
import type { RouterInputs, RouterOutputs } from "@lazuli/api";
import { occurrenceCreateSchema } from "@lazuli/validators";
import { monday, schoolToday, shiftDate } from "~/features/class-records/calendar-model";
import { useValidation } from "~/features/shared/task-form";
import { parseDateBR } from "~/lib/masks";
import { trpc } from "~/lib/trpc";
import { useOccurrenceResize } from "./occurrence-resize";
import { occurrenceCalendarHours } from "./occurrence-calendar-hours";
import { followUpHrefFor } from "./student-navigation";

const WEEK_END_OFFSET = 6;
export type OccurrenceStudent = { id: string; name: string };
export type OccurrenceFormProps = {
  onClose: () => void;
  student: OccurrenceStudent;
  onCreated?: ((id: string) => void) | undefined;
};
export type OccurrenceValues = {
  occurredOn: string;
  occurredTime: string;
  classSessionId: string;
  studentId: string;
  category: string;
  title: string;
  account: string;
  initialResponse: string;
};
type QueryModel<T> = {
  data: T | undefined;
  isPending: boolean;
  isFetching: boolean;
  isError: boolean;
  refetch: () => void;
};
type SaveModel = {
  isPending: boolean;
  error: { message: string } | null;
  mutate: (input: RouterInputs["occurrences"]["create"]) => void;
  reset: () => void;
};
export type OccurrenceFormModel = {
  outside: boolean;
  setOutside: (value: boolean) => void;
  student: OccurrenceStudent;
  mobileList: boolean;
  date: string;
  setDate: Dispatch<SetStateAction<string>>;
  view: CalendarView;
  setView: Dispatch<SetStateAction<CalendarView>>;
  values: OccurrenceValues;
  validation: ReturnType<typeof useValidation>;
  from: string;
  sessions: QueryModel<RouterOutputs["occurrences"]["sessions"]>;
  selected: RouterOutputs["occurrences"]["sessions"][number] | undefined;
  hours: ReturnType<typeof occurrenceCalendarHours>;
  calendarBusy: boolean;
  canSubmit: boolean;
  save: SaveModel;
  change: (name: keyof OccurrenceValues, value: string) => void;
  submit: (event: FormEvent<HTMLFormElement>) => void;
};
type OccurrenceData = Pick<
  OccurrenceFormModel,
  "from" | "sessions" | "selected" | "hours" | "calendarBusy" | "canSubmit"
> & { lessonId: string };

export function useOccurrenceFormModel({
  onClose,
  student,
  onCreated,
}: OccurrenceFormProps): OccurrenceFormModel {
  const [outside, setOutside] = useState(false);
  const mobileList = useTeacherMobileList();
  const [date, setDate] = useState(schoolToday);
  const [view, setView] = useState<CalendarView>("day");
  const [stored, setValues] = useState<OccurrenceValues>(() => initialValues(student));
  const [lessonTouched, setLessonTouched] = useState(false);
  const validation = useValidation();
  const prepareResize = useOccurrenceResize(outside, validation.body);
  const data = useOccurrenceData({ student, date, view, mobileList, stored, lessonTouched });
  // Until the teacher picks a lesson, the most recent one they taught is the answer.
  const values = { ...stored, classSessionId: data.lessonId };
  const save = useOccurrenceSave({ onClose, onCreated });
  function change(name: keyof OccurrenceValues, value: string): void {
    if (save.isPending) return;
    if (name === "classSessionId") setLessonTouched(true);
    setValues((current) => ({ ...current, [name]: value }));
    validation.clear(name);
    save.reset();
  }
  function submit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (save.isPending || !(outside || data.canSubmit)) return;
    const { occurredOn, occurredTime, classSessionId, ...common } = values;
    const input = outside
      ? {
          ...common,
          occurredOn: parseDateBR(occurredOn) ?? "",
          occurredTime,
        }
      : { ...common, classSessionId };
    const parsed = validation.validate(occurrenceCreateSchema, input);
    if (parsed) save.mutate(parsed);
  }
  return {
    outside,
    setOutside: (value) => {
      if (value === outside) return;
      prepareResize();
      setOutside(value);
    },
    student,
    mobileList,
    date,
    setDate,
    view,
    setView,
    values,
    validation,
    ...data,
    canSubmit: outside || data.canSubmit,
    save,
    change,
    submit,
  };
}

function initialValues(student: OccurrenceStudent): OccurrenceValues {
  return {
    occurredOn: schoolToday().split("-").toReversed().join("/"),
    occurredTime: "",
    classSessionId: "",
    studentId: student.id,
    category: "LEARNING",
    title: "",
    account: "",
    initialResponse: "",
  };
}

function useOccurrenceData({
  student,
  date,
  view,
  mobileList,
  stored,
  lessonTouched,
}: {
  student: OccurrenceStudent;
  date: string;
  view: CalendarView;
  mobileList: boolean;
  stored: OccurrenceValues;
  lessonTouched: boolean;
}): OccurrenceData {
  const from = view === "week" ? monday(date) : date;
  const sessions = useOccurrenceSessions({ student, from, date, view, mobileList });
  const lessonId = lessonTouched ? stored.classSessionId : (sessions.data?.[0]?.id ?? "");
  const selected = sessions.data?.find((row) => row.id === lessonId);
  const hours = occurrenceCalendarHours(sessions.data ?? []);
  const calendarBusy = [sessions.isPending, sessions.isFetching].some(Boolean);
  const canSubmit = Boolean(selected) && !calendarBusy && !sessions.isError;
  return { from, sessions, selected, hours, calendarBusy, canSubmit, lessonId };
}

function useOccurrenceSessions({
  student,
  from,
  date,
  view,
  mobileList,
}: {
  student: OccurrenceStudent;
  from: string;
  date: string;
  view: CalendarView;
  mobileList: boolean;
}): OccurrenceFormModel["sessions"] {
  const studentFilter = { studentId: student.id };
  const calendarSessions = trpc.occurrences.sessions.useQuery(
    {
      ...studentFilter,
      range: { from, to: view === "week" ? shiftDate(from, WEEK_END_OFFSET) : date },
    },
    { enabled: !mobileList },
  );
  const recentSessions = trpc.occurrences.sessions.useQuery(studentFilter, { enabled: mobileList });
  return mobileList ? recentSessions : calendarSessions;
}

const MOBILE_QUERY = "(max-width: 959px)";
function useTeacherMobileList(): boolean {
  const pathname = usePathname();
  const narrow = useSyncExternalStore(subscribeNarrow, narrowSnapshot, () => false);
  return pathname.startsWith("/professor/") && narrow;
}
function subscribeNarrow(callback: () => void): () => void {
  const media = globalThis.matchMedia(MOBILE_QUERY);
  media.addEventListener("change", callback);
  return () => media.removeEventListener("change", callback);
}
function narrowSnapshot(): boolean {
  return globalThis.matchMedia(MOBILE_QUERY).matches;
}

function useOccurrenceSave({
  onClose,
  onCreated,
}: Pick<OccurrenceFormProps, "onClose" | "onCreated">): SaveModel {
  const router = useRouter();
  const pathname = usePathname();
  const utils = trpc.useUtils();
  const save = trpc.occurrences.create.useMutation({
    onSuccess: async (result, submitted) => {
      await Promise.all([
        utils.occurrences.invalidate(),
        utils.dashboard.invalidate(),
        utils.students.health.invalidate(),
      ]);
      onClose();
      if (onCreated) onCreated(result.id);
      else
        router.push(
          followUpHrefFor(pathname, {
            studentId: submitted.studentId,
            selection: { kind: "occurrence", id: result.id },
          }),
        );
    },
  });
  return save;
}
