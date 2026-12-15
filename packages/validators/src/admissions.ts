import { leadSourceSchema, sourceDetailSchema, validateLeadSource } from "./lead-source.js";
import { z } from "zod";
import { leadInterestSchema } from "./leads.js";
import { civilDateSchema } from "./civil-date.js";
import { classFormatSchema, classScheduleTypeSchema, timeOfDaySchema } from "./class.js";
import { studentCreateInputSchema } from "./student.js";

const MAX_STATUSES = 3;
const MAX_INTERESTS = 4;
/** Every lead source plus "UNSPECIFIED" for leads registered without one. */
export const leadSourceFilterSchema = z.enum([...leadSourceSchema.options, "UNSPECIFIED"]);
const MAX_SOURCES = leadSourceFilterSchema.options.length;
const MAX_CALENDAR_SPAN_MS = 518_400_000;

const MAX_NAME = 160;
const MAX_NOTES = 2000;
const MAX_PAGE_SIZE = 100;
const DEFAULT_PAGE_SIZE = 25;
const contact = z.string().trim().max(MAX_NAME).nullable();
export const admissionIdSchema = z.object({ id: z.string().uuid() }).strict();
export const admissionValuesSchema = z
  .object({
    contactName: contact.optional(),
    source: leadSourceSchema.nullish(),
    sourceDetail: sourceDetailSchema,
    fullName: z.string().trim().min(1, "Informe o nome.").max(MAX_NAME),
    phone: contact,
    email: z
      .union([z.string().trim().email("Informe um e-mail válido."), z.literal("")])
      .nullable(),
    notes: z.string().trim().max(MAX_NOTES).nullable(),
    studentId: z.string().uuid().nullable(),
    stageId: z.string().uuid().nullable(),
    scheduleType: classScheduleTypeSchema,
    format: classFormatSchema,
  })
  .strict()
  .superRefine(validateLeadSource)
  .superRefine((value, context) => {
    if (!value.phone && !value.email)
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["phone"],
        message: "Informe telefone ou e-mail de contato.",
      });
  });
export const admissionSaveSchema = z
  .object({ id: z.string().uuid(), values: admissionValuesSchema })
  .strict();
export const admissionListSchema = z
  .object({
    stageId: z.union([z.string().uuid(), z.literal("unknown")]).optional(),
    queue: z.enum(["regular", "ppt", "unspecified"]).optional(),
    /** Who arrived on this day or after it, in the school's time. */
    arrivedFrom: civilDateSchema.optional(),
    search: z.string().trim().max(MAX_NAME).default(""),
    statuses: z
      .array(z.enum(["WAITING", "ENROLLED", "ARCHIVED"]))
      .max(MAX_STATUSES)
      .default(["WAITING"]),
    interests: z.array(leadInterestSchema).max(MAX_INTERESTS).default([]),
    sources: z.array(leadSourceFilterSchema).max(MAX_SOURCES).default([]),
    unlinkedOnly: z.boolean().default(false),
    page: z.number().int().min(1).default(1),
    pageSize: z.number().int().min(1).max(MAX_PAGE_SIZE).default(DEFAULT_PAGE_SIZE),
  })
  .strict();
export const admissionMatchesSchema = admissionIdSchema.extend({ date: civilDateSchema });
export const entryVisitScheduleSchema = z
  .object({
    id: z.string().uuid(),
    candidateId: z.string().uuid(),
    date: civilDateSchema,
    previousVisitId: z.string().uuid().optional(),
    notes: z.string().trim().max(MAX_NOTES).default(""),
    meeting: z.discriminatedUnion("kind", [
      z
        .object({
          kind: z.literal("TRIAL"),
          classId: z.string().uuid(),
          scheduleSlotId: z.string().uuid().nullable(),
          classSessionId: z.string().uuid().nullable(),
        })
        .strict(),
      z
        .object({
          kind: z.literal("INTRODUCTION"),
          teacherId: z.string().uuid(),
          startTime: timeOfDaySchema,
          endTime: timeOfDaySchema,
          format: classFormatSchema,
        })
        .strict(),
    ]),
  })
  .strict()
  .superRefine((value, context) => {
    if (value.meeting.kind === "INTRODUCTION" && value.meeting.startTime >= value.meeting.endTime)
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["meeting", "endTime"],
        message: "O término deve ser posterior ao início.",
      });
    if (
      value.meeting.kind === "TRIAL" &&
      !value.meeting.scheduleSlotId &&
      !value.meeting.classSessionId
    )
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["meeting"],
        message: "Escolha um encontro da turma.",
      });
  });
export const entryVisitOutcomeSchema = admissionIdSchema
  .extend({
    status: z.enum(["ATTENDED", "ABSENT", "CANCELLED"]),
    notes: z.string().trim().max(MAX_NOTES).default(""),
  })
  .superRefine((value, context) => {
    if (value.status === "CANCELLED" && !value.notes)
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["notes"],
        message: "Informe o motivo do cancelamento.",
      });
  });
export const admissionEnrollSchema = admissionMatchesSchema
  .extend({
    classId: z.string().uuid(),
    student: z.discriminatedUnion("mode", [
      z.object({ mode: z.literal("existing"), id: z.string().uuid() }).strict(),
      z.object({ mode: z.literal("create"), values: studentCreateInputSchema }).strict(),
    ]),
  })
  .strict();

export const entryVisitGuestsSchema = z
  .object({
    classId: z.string().uuid(),
    date: civilDateSchema,
    scheduleSlotId: z.string().uuid().nullable(),
    classSessionId: z.string().uuid().nullable(),
  })
  .strict()
  .refine(
    (value) => Boolean(value.scheduleSlotId) !== Boolean(value.classSessionId),
    "Informe um único encontro.",
  );

export const entryVisitCalendarSchema = z
  .object({
    candidateId: z.string().uuid(),
    from: civilDateSchema,
    through: civilDateSchema,
    teacherId: z.string().uuid().optional(),
    previousVisitId: z.string().uuid().optional(),
  })
  .strict()
  .refine(
    (value) =>
      value.from <= value.through &&
      Date.parse(value.through) - Date.parse(value.from) <= MAX_CALENDAR_SPAN_MS,
    {
      path: ["through"],
      message: "Consulte até sete dias por vez.",
    },
  );
